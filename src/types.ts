import type {
  AppliedMemoryExplanation,
  AutoFixRecord,
  AutoFixValidation,
  DuplicateMemoryCandidate,
  IntegrationStatus,
  MemoryActivityEntry,
  MemoryApprovalHistoryEntry,
  MemoryProposal,
  ReviewerDimension,
  ReviewFinding,
  ReviewPassStat,
  ReviewRecord,
  ReviewSummary,
  SeverityBreakdown,
  SeverityLevel,
} from '../server/types';

export type {
  AppliedMemoryExplanation,
  AutoFixRecord,
  AutoFixValidation,
  DuplicateMemoryCandidate,
  IntegrationStatus,
  MemoryActivityEntry,
  MemoryApprovalHistoryEntry,
  MemoryProposal,
  ReviewerDimension,
  ReviewFinding,
  ReviewPassStat,
  ReviewRecord,
  ReviewSummary,
  SeverityLevel,
};

export type AppPage = 'dashboard' | 'new-review' | 'report' | 'history' | 'memory' | 'settings';

export interface DashboardData {
  metrics: {
    totalReviews: number;
    issuesIdentified: number;
    securityFindings: number;
    acceptedFixes: number;
    resolvedFindings: number;
    memoriesRetained: number;
    verifiedStandardsCount: number;
    memoryRecallsCount: number;
    reflectEventsCount: number;
  };
  analytics: {
    findingsBySeverity: SeverityBreakdown;
    commonCategories: Array<{ category: string; count: number }>;
    recurringPatterns: Array<{ title: string; count: number; category: string }>;
    issueTrends: Array<{
      id: string;
      fileName: string;
      createdAt: string;
      totalFindings: number;
      securityCount: number;
      memoriesAppliedCount: number;
    }>;
  };
  recentReviews: Array<{
    id: string;
    createdAt: string;
    fileName: string;
    language: 'python';
    overallSummary: string;
    riskAssessment: ReviewSummary['riskAssessment'];
    totalFindings: number;
    memoriesAppliedCount: number;
    status: ReviewRecord['status'];
    reviewDurationMs?: number;
  }>;
  recentActivity: MemoryActivityEntry[];
  integrationStatus: IntegrationStatus;
}

export interface ReviewListItem {
  id: string;
  createdAt: string;
  fileName: string;
  language: 'python';
  contextDescription: string;
  summary: ReviewSummary;
  modelUsed: string | null;
  groqStatus: ReviewRecord['groqStatus'];
  hindsightStatus: ReviewRecord['hindsightStatus'];
  status: ReviewRecord['status'];
  reviewDurationMs?: number;
}

export interface MemoriesPayload {
  proposals: MemoryProposal[];
  activity: MemoryActivityEntry[];
  hindsightBank: {
    ok: boolean;
    configured: boolean;
    items: Array<{ id: string; text: string; type: string; tags?: string[]; date?: string }>;
    total: number;
    error?: string;
  };
  bankId: string;
  hindsightConfigured: boolean;
}

export interface AppSettingsPayload {
  settings: {
    groqModel: string;
    hindsightBankId: string;
    autoRecall: boolean;
  };
  status: IntegrationStatus;
}

export interface DemoSnippet {
  id: string;
  label: string;
  fileName: string;
  context: string;
  code: string;
}

export const DEMO_SNIPPETS: DemoSnippet[] = [
  {
    id: 'sqli-first',
    label: 'Demo 1: SQL Concatenation',
    fileName: 'auth_repository.py',
    context: 'First review: user authentication lookup service against PostgreSQL',
    code: `import psycopg2

def authenticate_user(conn, username: str, password_hash: str):
    cursor = conn.cursor()
    query = "SELECT id, role FROM users WHERE username = '" + username + "' AND password_hash = '" + password_hash + "'"
    cursor.execute(query)
    row = cursor.fetchone()
    return row
`,
  },
  {
    id: 'sqli-second',
    label: 'Demo 2: f-string SQL',
    fileName: 'orders_service.py',
    context: 'Second review: order lookup service submitted after confirming parameterized query standard',
    code: `import sqlite3

def find_orders_by_customer(db_path: str, customer_email: str):
    conn = sqlite3.connect(db_path)
    try:
        cursor = conn.cursor()
        cursor.execute(f"SELECT order_id, total_cents FROM orders WHERE email = '{customer_email}'")
        return cursor.fetchall()
    except:
        return []
    finally:
        conn.close()
`,
  },
  {
    id: 'clean-parameterized',
    label: 'Safe Parameterized SQL',
    fileName: 'safe_user_store.py',
    context: 'Compliant Python repository using parameterized SQL and explicit error handling',
    code: `import logging
import sqlite3
from typing import Optional, Tuple

logger = logging.getLogger(__name__)

def get_active_user(conn: sqlite3.Connection, user_id: int) -> Optional[Tuple[int, str]]:
    try:
        with conn:
            cursor = conn.cursor()
            try:
                cursor.execute(
                    "SELECT id, email FROM users WHERE id = ? AND is_active = 1",
                    (user_id,),
                )
                return cursor.fetchone()
            finally:
                cursor.close()
    except sqlite3.Error as exc:
        logger.error("Database lookup failed for user_id=%s: %s", user_id, exc)
        raise
`,
  },
];
