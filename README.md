# CodeMind AI

### An AI Code Reviewer That Learns Your Team's Engineering Standards

CodeMind AI is an intelligent Python code review platform that combines deterministic static analysis, AI-powered code review, and persistent engineering memory to make code reviews more consistent over time.

Unlike traditional code review tools that analyze every submission independently, CodeMind AI uses **Hindsight memory** to retain developer-approved coding standards, recall relevant knowledge during future reviews, and improve its recommendations based on verified team decisions.

---

## Key Features

- **Python AST Analysis:** Detects potential security vulnerabilities, bugs, unsafe patterns, and code quality issues using Python's Abstract Syntax Tree.
- **AI-Powered Code Review:** Uses Groq inference to provide contextual analysis and structured review findings.
- **Persistent Team Memory:** Uses Hindsight to retain, recall, and reflect on engineering knowledge.
- **Learning from Developer Decisions:** Only developer-approved standards become verified team knowledge.
- **AI AutoFix:** Generates suggested code fixes with a reviewable diff.
- **Fix Verification:** Tracks fixes through acceptance and follow-up verification.
- **Review History:** Maintains previous reviews, findings, and memory activity.
- **Dashboard & Analytics:** Tracks findings, severity distribution, recurring patterns, and team standards.

## How It Works

```text
       Python Source Code
               |
               v
       Python AST Analysis
               |
               v
       AI-Powered Review
          (Groq)
               |
               v
       Hindsight Memory Recall
               |
               v
       Context-Aware Findings
               |
               v
       Developer Review
               |
        +------+------+
        |             |
        v             v
   Approve/Correct   Reject
        |
        v
   Hindsight Retain
        |
        v
   Verified Team Memory
        |
        v
   Better Future Reviews
```

## Technology Stack

| Layer | Technologies |
|---|---|
| Frontend | React, TypeScript |
| Backend | Node.js, TypeScript |
| Static Analysis | Python 3.11 AST |
| AI Inference | Groq API |
| Persistent Memory | Hindsight SDK |
| Database | SQLite / PostgreSQL |
| Build Tooling | Vite, Bun |

## Hindsight Integration

Hindsight is the core learning component of CodeMind AI.

The platform uses three key memory capabilities:

**1. Retain**

Stores developer-approved coding standards and engineering decisions as persistent memory.

**2. Recall**

Retrieves relevant verified standards when analyzing new code submissions.

**3. Reflect**

Identifies higher-level engineering insights from existing memory and supporting evidence. Proposed insights remain subject to developer approval.

This creates a continuous learning workflow in which verified engineering knowledge can influence future code reviews.

## AutoFix Workflow

CodeMind AI provides a controlled fix lifecycle:

1. Fix generated.
2. Awaiting developer approval.
3. Accepted and awaiting verification.
4. Verified as resolved.
5. Verification failed, if the issue remains.
6. Rejected, if the developer declines the fix.

A fix is not considered resolved merely because it was accepted. A follow-up review must verify the result.

## Security and Reliability

- Submitted Python code is analyzed without executing it.
- API credentials are kept on the server side.
- Database queries use parameterized operations.
- Static analysis provides deterministic checks alongside AI-generated insights.
- Developer approval controls which standards become trusted team memory.

## Getting Started

### Prerequisites

- Node.js
- Bun
- Python 3.11
- Groq API key
- Hindsight API key
- PostgreSQL (optional; SQLite is the default)

### Environment Configuration

Create your environment configuration using `.env.example`.

Configure the required server-side variables:

```env
GROQ_API_KEY=your_groq_api_key
HINDSIGHT_API_KEY=your_hindsight_api_key
HINDSIGHT_BANK_ID=your_hindsight_bank_id
DATABASE_URL=your_postgresql_connection_string
```

`DATABASE_URL` is optional when using the default SQLite configuration.

Never commit real API keys or database credentials.

### Run Locally

```bash
bun install
bun run dev
```

Use the scripts defined in `package.json` for the available development and production commands.

## Current Project Status

**Working Prototype – Under Active Development**

Implemented and tested capabilities include:

- Python AST-based static analysis.
- Groq-powered code review.
- Hindsight retain, recall, and reflect workflows.
- Developer-controlled memory approval.
- AI AutoFix with follow-up verification.
- Persistent review history and dashboard analytics.

The project is under active development, with further improvements planned for analysis coverage, memory relevance, and broader language support.

## Future Scope

- Support for additional programming languages.
- Deeper integration with GitHub pull requests.
- Team-level coding standard management.
- Advanced memory relevance and retrieval.
- CI/CD pipeline integration.
- More comprehensive static analysis.

## Author

**Shaik**

GitHub: [@mfshaik99](https://github.com/mfshaik99)

## Acknowledgements

- [Hindsight](https://github.com/vectorize-io/hindsight) – Persistent AI memory.
- [Groq](https://groq.com/) – Fast AI inference.
- [Python](https://www.python.org/) – Static analysis foundation.

---

**CodeMind AI — Review code. Learn standards. Improve continuously.**
