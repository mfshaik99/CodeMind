import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync as DatabaseSyncType } from 'node:sqlite';
import { Pool } from 'pg';
import type {
  AutoFixRecord,
  MemoryActivityEntry,
  MemoryApprovalHistoryEntry,
  MemoryProposal,
  ReviewFinding,
  ReviewRecord,
  TrustTier,
} from '../types.ts';
import { getDefaultGroqModel } from '../services/groqService.ts';
import { getDefaultBankId } from '../services/hindsightService.ts';

export interface AppSettings {
  groqModel: string;
  hindsightBankId: string;
  autoRecall: boolean;
}

interface ProposalMetadata {
  originalProblem?: string;
  correctedRecommendation?: string;
  developerExplanation?: string;
  technology?: string;
  approvalHistory?: MemoryApprovalHistoryEntry[];
  reflectFacts?: Array<{ id: string; text: string; type: string }>;
}

function safeJsonParse<T>(raw: unknown): T | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

class Store {
  private sqlite: DatabaseSyncType | null = null;
  private pgPool: Pool | null = null;
  private initialized = false;
  private initPromise: Promise<void> | null = null;

  public getEngine(): 'postgresql' | 'sqlite' {
    return process.env.DATABASE_URL?.trim() ? 'postgresql' : 'sqlite';
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      const dbUrl = process.env.DATABASE_URL?.trim();
      if (dbUrl) {
        const pool = new Pool({
          connectionString: dbUrl,
          connectionTimeoutMillis: 8000,
          idleTimeoutMillis: 30000,
          max: 10,
        });
        pool.on('error', (err) => {
          console.error('PostgreSQL pool idle client error (handled):', err.message);
        });
        this.pgPool = pool;
        try {
          await pool.query(`
        CREATE TABLE IF NOT EXISTS reviews (
          id TEXT PRIMARY KEY,
          created_at TEXT NOT NULL,
          file_name TEXT NOT NULL,
          language TEXT NOT NULL,
          context_description TEXT NOT NULL,
          source_code TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          status TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS memory_proposals (
          id TEXT PRIMARY KEY,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          review_id TEXT,
          finding_id TEXT,
          title TEXT NOT NULL,
          content TEXT NOT NULL,
          language TEXT NOT NULL,
          category TEXT NOT NULL,
          severity TEXT NOT NULL,
          source_context TEXT NOT NULL,
          trust_tier TEXT NOT NULL,
          hindsight_synced INTEGER NOT NULL DEFAULT 0,
          hindsight_document_id TEXT,
          hindsight_error TEXT,
          metadata_json TEXT
        );
        ALTER TABLE memory_proposals ADD COLUMN IF NOT EXISTS metadata_json TEXT;
        CREATE TABLE IF NOT EXISTS memory_activity (
          id TEXT PRIMARY KEY,
          created_at TEXT NOT NULL,
          operation TEXT NOT NULL,
          status TEXT NOT NULL,
          summary TEXT NOT NULL,
          bank_id TEXT NOT NULL,
          review_id TEXT,
          details TEXT
        );
        CREATE TABLE IF NOT EXISTS auto_fixes (
          id TEXT PRIMARY KEY,
          review_id TEXT NOT NULL,
          finding_id TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          status TEXT NOT NULL,
          resolution_state TEXT NOT NULL,
          resolved_by_review_id TEXT,
          payload_json TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS app_settings (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );
      `);
        } catch (err) {
          this.pgPool = null;
          await pool.end().catch(() => undefined);
          throw err;
        }
    } else {
      const { DatabaseSync } = await import('node:sqlite');
      const dataDir = path.resolve(process.cwd(), '.data');
      fs.mkdirSync(dataDir, { recursive: true });
      const dbPath = path.join(dataDir, 'codemind.sqlite');
      this.sqlite = new DatabaseSync(dbPath);
      this.sqlite.exec(`
        CREATE TABLE IF NOT EXISTS reviews (
          id TEXT PRIMARY KEY,
          created_at TEXT NOT NULL,
          file_name TEXT NOT NULL,
          language TEXT NOT NULL,
          context_description TEXT NOT NULL,
          source_code TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          status TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS memory_proposals (
          id TEXT PRIMARY KEY,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          review_id TEXT,
          finding_id TEXT,
          title TEXT NOT NULL,
          content TEXT NOT NULL,
          language TEXT NOT NULL,
          category TEXT NOT NULL,
          severity TEXT NOT NULL,
          source_context TEXT NOT NULL,
          trust_tier TEXT NOT NULL,
          hindsight_synced INTEGER NOT NULL DEFAULT 0,
          hindsight_document_id TEXT,
          hindsight_error TEXT,
          metadata_json TEXT
        );
        CREATE TABLE IF NOT EXISTS memory_activity (
          id TEXT PRIMARY KEY,
          created_at TEXT NOT NULL,
          operation TEXT NOT NULL,
          status TEXT NOT NULL,
          summary TEXT NOT NULL,
          bank_id TEXT NOT NULL,
          review_id TEXT,
          details TEXT
        );
        CREATE TABLE IF NOT EXISTS auto_fixes (
          id TEXT PRIMARY KEY,
          review_id TEXT NOT NULL,
          finding_id TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          status TEXT NOT NULL,
          resolution_state TEXT NOT NULL,
          resolved_by_review_id TEXT,
          payload_json TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS app_settings (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );
      `);

      // Safe backward-compatible migration for existing SQLite databases
      const cols = this.sqlite
        .prepare('PRAGMA table_info(memory_proposals)')
        .all() as Array<{ name: string }>;
      if (!cols.some((c) => c.name === 'metadata_json')) {
        this.sqlite.exec('ALTER TABLE memory_proposals ADD COLUMN metadata_json TEXT');
      }
    }

      this.initialized = true;
    })();

    try {
      await this.initPromise;
    } catch (err) {
      this.initPromise = null;
      throw err;
    }
  }

  async ping(): Promise<{ connected: boolean; error?: string }> {
    try {
      await this.init();
      if (this.pgPool) {
        await this.pgPool.query('SELECT 1');
      } else if (this.sqlite) {
        this.sqlite.prepare('SELECT 1').get();
      }
      return { connected: true };
    } catch (err) {
      return {
        connected: false,
        error: err instanceof Error ? err.message : 'Database connection check failed',
      };
    }
  }

  async saveReview(review: ReviewRecord): Promise<void> {
    await this.init();
    const payloadJson = JSON.stringify(review);
    if (this.pgPool) {
      await this.pgPool.query(
        `INSERT INTO reviews (id, created_at, file_name, language, context_description, source_code, payload_json, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (id) DO UPDATE SET payload_json = EXCLUDED.payload_json, status = EXCLUDED.status`,
        [
          review.id,
          review.createdAt,
          review.fileName,
          review.language,
          review.contextDescription,
          review.sourceCode,
          payloadJson,
          review.status,
        ],
      );
    } else if (this.sqlite) {
      this.sqlite
        .prepare(
          `INSERT INTO reviews (id, created_at, file_name, language, context_description, source_code, payload_json, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (id) DO UPDATE SET payload_json = excluded.payload_json, status = excluded.status`,
        )
        .run(
          review.id,
          review.createdAt,
          review.fileName,
          review.language,
          review.contextDescription,
          review.sourceCode,
          payloadJson,
          review.status,
        );
    }
  }

  async listReviews(): Promise<ReviewRecord[]> {
    await this.init();
    if (this.pgPool) {
      const res = await this.pgPool.query(
        'SELECT payload_json FROM reviews ORDER BY created_at DESC LIMIT 100',
      );
      return res.rows
        .map((r) => safeJsonParse<ReviewRecord>(r.payload_json))
        .filter((r): r is ReviewRecord => r !== null);
    }
    if (this.sqlite) {
      const rows = this.sqlite
        .prepare('SELECT payload_json FROM reviews ORDER BY created_at DESC LIMIT 100')
        .all() as Array<{ payload_json: string }>;
      return rows
        .map((r) => safeJsonParse<ReviewRecord>(r.payload_json))
        .filter((r): r is ReviewRecord => r !== null);
    }
    return [];
  }

  async getReview(id: string): Promise<ReviewRecord | null> {
    await this.init();
    if (this.pgPool) {
      const res = await this.pgPool.query('SELECT payload_json FROM reviews WHERE id = $1', [id]);
      if (res.rows.length === 0) return null;
      return safeJsonParse<ReviewRecord>(res.rows[0].payload_json);
    }
    if (this.sqlite) {
      const row = this.sqlite
        .prepare('SELECT payload_json FROM reviews WHERE id = ?')
        .get(id) as { payload_json: string } | undefined;
      return row ? safeJsonParse<ReviewRecord>(row.payload_json) : null;
    }
    return null;
  }

  async updateFindingFeedback(
    reviewId: string,
    findingId: string,
    update: {
      developerStatus: ReviewFinding['developerStatus'];
      developerNote?: string;
      recommendation?: string;
    },
  ): Promise<ReviewRecord | null> {
    const review = await this.getReview(reviewId);
    if (!review) return null;

    let updated = false;
    review.findings = review.findings.map((f) => {
      if (f.id !== findingId) return f;
      updated = true;
      return {
        ...f,
        developerStatus: update.developerStatus,
        developerNote: update.developerNote ?? f.developerNote,
        recommendation: update.recommendation ?? f.recommendation,
      };
    });

    if (!updated) return null;
    review.status = 'feedback_recorded';
    await this.saveReview(review);
    return review;
  }

  async saveAutoFix(fix: AutoFixRecord): Promise<void> {
    await this.init();
    const payloadJson = JSON.stringify(fix);
    if (this.pgPool) {
      await this.pgPool.query(
        `INSERT INTO auto_fixes (
          id, review_id, finding_id, created_at, updated_at, status, resolution_state, resolved_by_review_id, payload_json
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
        ON CONFLICT (id) DO UPDATE SET
          updated_at = EXCLUDED.updated_at,
          status = EXCLUDED.status,
          resolution_state = EXCLUDED.resolution_state,
          resolved_by_review_id = EXCLUDED.resolved_by_review_id,
          payload_json = EXCLUDED.payload_json`,
        [
          fix.id,
          fix.reviewId,
          fix.findingId,
          fix.createdAt,
          fix.updatedAt,
          fix.status,
          fix.resolutionState,
          fix.resolvedByReviewId ?? null,
          payloadJson,
        ],
      );
    } else if (this.sqlite) {
      this.sqlite
        .prepare(
          `INSERT INTO auto_fixes (
            id, review_id, finding_id, created_at, updated_at, status, resolution_state, resolved_by_review_id, payload_json
          ) VALUES (?,?,?,?,?,?,?,?,?)
          ON CONFLICT (id) DO UPDATE SET
            updated_at = excluded.updated_at,
            status = excluded.status,
            resolution_state = excluded.resolution_state,
            resolved_by_review_id = excluded.resolved_by_review_id,
            payload_json = excluded.payload_json`,
        )
        .run(
          fix.id,
          fix.reviewId,
          fix.findingId,
          fix.createdAt,
          fix.updatedAt,
          fix.status,
          fix.resolutionState,
          fix.resolvedByReviewId ?? null,
          payloadJson,
        );
    }
  }

  async getAutoFix(id: string): Promise<AutoFixRecord | null> {
    await this.init();
    if (this.pgPool) {
      const res = await this.pgPool.query('SELECT payload_json FROM auto_fixes WHERE id = $1', [id]);
      if (res.rows.length === 0) return null;
      return safeJsonParse<AutoFixRecord>(res.rows[0].payload_json);
    }
    if (this.sqlite) {
      const row = this.sqlite
        .prepare('SELECT payload_json FROM auto_fixes WHERE id = ?')
        .get(id) as { payload_json: string } | undefined;
      return row ? safeJsonParse<AutoFixRecord>(row.payload_json) : null;
    }
    return null;
  }

  async listAutoFixesByReview(reviewId: string): Promise<AutoFixRecord[]> {
    await this.init();
    if (this.pgPool) {
      const res = await this.pgPool.query(
        'SELECT payload_json FROM auto_fixes WHERE review_id = $1 ORDER BY updated_at DESC',
        [reviewId],
      );
      return res.rows
        .map((r) => safeJsonParse<AutoFixRecord>(r.payload_json))
        .filter((f): f is AutoFixRecord => f !== null);
    }
    if (this.sqlite) {
      const rows = this.sqlite
        .prepare('SELECT payload_json FROM auto_fixes WHERE review_id = ? ORDER BY updated_at DESC')
        .all(reviewId) as Array<{ payload_json: string }>;
      return rows
        .map((r) => safeJsonParse<AutoFixRecord>(r.payload_json))
        .filter((f): f is AutoFixRecord => f !== null);
    }
    return [];
  }

  async listAllAutoFixes(): Promise<AutoFixRecord[]> {
    await this.init();
    if (this.pgPool) {
      const res = await this.pgPool.query(
        'SELECT payload_json FROM auto_fixes ORDER BY updated_at DESC LIMIT 200',
      );
      return res.rows
        .map((r) => safeJsonParse<AutoFixRecord>(r.payload_json))
        .filter((f): f is AutoFixRecord => f !== null);
    }
    if (this.sqlite) {
      const rows = this.sqlite
        .prepare('SELECT payload_json FROM auto_fixes ORDER BY updated_at DESC LIMIT 200')
        .all() as Array<{ payload_json: string }>;
      return rows
        .map((r) => safeJsonParse<AutoFixRecord>(r.payload_json))
        .filter((f): f is AutoFixRecord => f !== null);
    }
    return [];
  }

  async saveMemoryProposal(item: MemoryProposal): Promise<void> {
    await this.init();
    const metadata: ProposalMetadata = {
      originalProblem: item.originalProblem,
      correctedRecommendation: item.correctedRecommendation,
      developerExplanation: item.developerExplanation,
      technology: item.technology,
      approvalHistory: item.approvalHistory,
      reflectFacts: item.reflectFacts,
    };
    const metadataJson = JSON.stringify(metadata);

    if (this.pgPool) {
      await this.pgPool.query(
        `INSERT INTO memory_proposals (
          id, created_at, updated_at, review_id, finding_id, title, content, language,
          category, severity, source_context, trust_tier, hindsight_synced,
          hindsight_document_id, hindsight_error, metadata_json
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
        ON CONFLICT (id) DO UPDATE SET
          updated_at = EXCLUDED.updated_at,
          title = EXCLUDED.title,
          content = EXCLUDED.content,
          category = EXCLUDED.category,
          severity = EXCLUDED.severity,
          trust_tier = EXCLUDED.trust_tier,
          hindsight_synced = EXCLUDED.hindsight_synced,
          hindsight_document_id = EXCLUDED.hindsight_document_id,
          hindsight_error = EXCLUDED.hindsight_error,
          metadata_json = EXCLUDED.metadata_json`,
        [
          item.id,
          item.createdAt,
          item.updatedAt,
          item.reviewId ?? null,
          item.findingId ?? null,
          item.title,
          item.content,
          item.language,
          item.category,
          item.severity,
          item.sourceContext,
          item.trustTier,
          item.hindsightSynced ? 1 : 0,
          item.hindsightDocumentId ?? null,
          item.hindsightError ?? null,
          metadataJson,
        ],
      );
    } else if (this.sqlite) {
      this.sqlite
        .prepare(
          `INSERT INTO memory_proposals (
            id, created_at, updated_at, review_id, finding_id, title, content, language,
            category, severity, source_context, trust_tier, hindsight_synced,
            hindsight_document_id, hindsight_error, metadata_json
          ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
          ON CONFLICT (id) DO UPDATE SET
            updated_at = excluded.updated_at,
            title = excluded.title,
            content = excluded.content,
            category = excluded.category,
            severity = excluded.severity,
            trust_tier = excluded.trust_tier,
            hindsight_synced = excluded.hindsight_synced,
            hindsight_document_id = excluded.hindsight_document_id,
            hindsight_error = excluded.hindsight_error,
            metadata_json = excluded.metadata_json`,
        )
        .run(
          item.id,
          item.createdAt,
          item.updatedAt,
          item.reviewId ?? null,
          item.findingId ?? null,
          item.title,
          item.content,
          item.language,
          item.category,
          item.severity,
          item.sourceContext,
          item.trustTier,
          item.hindsightSynced ? 1 : 0,
          item.hindsightDocumentId ?? null,
          item.hindsightError ?? null,
          metadataJson,
        );
    }
  }

  private mapMemoryProposalRow(r: Record<string, unknown>): MemoryProposal {
    const meta = safeJsonParse<ProposalMetadata>(r.metadata_json) ?? {};
    return {
      id: String(r.id),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
      reviewId: r.review_id ? String(r.review_id) : undefined,
      findingId: r.finding_id ? String(r.finding_id) : undefined,
      title: String(r.title),
      content: String(r.content),
      originalProblem: meta.originalProblem,
      correctedRecommendation: meta.correctedRecommendation,
      developerExplanation: meta.developerExplanation,
      technology: meta.technology,
      approvalHistory: meta.approvalHistory,
      reflectFacts: meta.reflectFacts,
      language: String(r.language),
      category: r.category as MemoryProposal['category'],
      severity: r.severity as MemoryProposal['severity'],
      sourceContext: String(r.source_context),
      trustTier: r.trust_tier as TrustTier,
      hindsightSynced: Boolean(Number(r.hindsight_synced)),
      hindsightDocumentId: r.hindsight_document_id ? String(r.hindsight_document_id) : undefined,
      hindsightError: r.hindsight_error ? String(r.hindsight_error) : undefined,
    };
  }

  async listMemoryProposals(): Promise<MemoryProposal[]> {
    await this.init();
    if (this.pgPool) {
      const res = await this.pgPool.query(
        'SELECT * FROM memory_proposals ORDER BY updated_at DESC LIMIT 200',
      );
      return res.rows.map((r) => this.mapMemoryProposalRow(r as Record<string, unknown>));
    }
    if (this.sqlite) {
      const rows = this.sqlite
        .prepare('SELECT * FROM memory_proposals ORDER BY updated_at DESC LIMIT 200')
        .all() as Array<Record<string, unknown>>;
      return rows.map((r) => this.mapMemoryProposalRow(r));
    }
    return [];
  }

  async getMemoryProposal(id: string): Promise<MemoryProposal | null> {
    await this.init();
    if (this.pgPool) {
      const res = await this.pgPool.query('SELECT * FROM memory_proposals WHERE id = $1', [id]);
      if (res.rows.length === 0) return null;
      return this.mapMemoryProposalRow(res.rows[0] as Record<string, unknown>);
    }
    if (this.sqlite) {
      const row = this.sqlite
        .prepare('SELECT * FROM memory_proposals WHERE id = ?')
        .get(id) as Record<string, unknown> | undefined;
      return row ? this.mapMemoryProposalRow(row) : null;
    }
    return null;
  }

  async logActivity(entry: MemoryActivityEntry): Promise<void> {
    await this.init();
    if (this.pgPool) {
      await this.pgPool.query(
        `INSERT INTO memory_activity (id, created_at, operation, status, summary, bank_id, review_id, details)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          entry.id,
          entry.createdAt,
          entry.operation,
          entry.status,
          entry.summary,
          entry.bankId,
          entry.reviewId ?? null,
          entry.details ?? null,
        ],
      );
    } else if (this.sqlite) {
      this.sqlite
        .prepare(
          `INSERT INTO memory_activity (id, created_at, operation, status, summary, bank_id, review_id, details)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          entry.id,
          entry.createdAt,
          entry.operation,
          entry.status,
          entry.summary,
          entry.bankId,
          entry.reviewId ?? null,
          entry.details ?? null,
        );
    }
  }

  async listActivity(limit = 50): Promise<MemoryActivityEntry[]> {
    await this.init();
    const mapRow = (r: Record<string, unknown>): MemoryActivityEntry => ({
      id: String(r.id),
      createdAt: String(r.created_at),
      operation: r.operation as MemoryActivityEntry['operation'],
      status: r.status as MemoryActivityEntry['status'],
      summary: String(r.summary),
      bankId: String(r.bank_id),
      reviewId: r.review_id ? String(r.review_id) : undefined,
      details: r.details ? String(r.details) : undefined,
    });

    if (this.pgPool) {
      const res = await this.pgPool.query(
        'SELECT * FROM memory_activity ORDER BY created_at DESC LIMIT $1',
        [limit],
      );
      return res.rows.map(mapRow);
    }
    if (this.sqlite) {
      const rows = this.sqlite
        .prepare('SELECT * FROM memory_activity ORDER BY created_at DESC LIMIT ?')
        .all(limit) as Array<Record<string, unknown>>;
      return rows.map(mapRow);
    }
    return [];
  }

  async getSettings(): Promise<AppSettings> {
    await this.init();
    const defaults: AppSettings = {
      groqModel: getDefaultGroqModel(),
      hindsightBankId: getDefaultBankId(),
      autoRecall: true,
    };

    const rows: Array<{ key: string; value: string }> = this.pgPool
      ? ((await this.pgPool.query('SELECT key, value FROM app_settings')).rows as Array<{
          key: string;
          value: string;
        }>)
      : this.sqlite
        ? (this.sqlite.prepare('SELECT key, value FROM app_settings').all() as Array<{
            key: string;
            value: string;
          }>)
        : [];

    for (const row of rows) {
      if (row.key === 'groqModel' && row.value) defaults.groqModel = row.value;
      if (row.key === 'hindsightBankId' && row.value) defaults.hindsightBankId = row.value;
      if (row.key === 'autoRecall') defaults.autoRecall = row.value !== 'false';
    }
    return defaults;
  }

  async updateSettings(partial: Partial<AppSettings>): Promise<AppSettings> {
    await this.init();
    const upsert = async (key: string, value: string) => {
      if (this.pgPool) {
        await this.pgPool.query(
          `INSERT INTO app_settings (key, value) VALUES ($1, $2)
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
          [key, value],
        );
      } else if (this.sqlite) {
        this.sqlite
          .prepare(
            `INSERT INTO app_settings (key, value) VALUES (?, ?)
             ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
          )
          .run(key, value);
      }
    };

    if (typeof partial.groqModel === 'string' && partial.groqModel.trim()) {
      await upsert('groqModel', partial.groqModel.trim());
    }
    if (typeof partial.hindsightBankId === 'string' && partial.hindsightBankId.trim()) {
      await upsert('hindsightBankId', partial.hindsightBankId.trim());
    }
    if (typeof partial.autoRecall === 'boolean') {
      await upsert('autoRecall', String(partial.autoRecall));
    }
    return this.getSettings();
  }
}

export const store = new Store();
