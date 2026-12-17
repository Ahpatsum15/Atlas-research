<p align="center">
  <img src="public/assets/aistudio/Gemini_Generated_Image_bd360cc414554d5e_0b2db0ed.jpeg" alt="Research Atlas Logo" width="160" />
</p>

# Research Atlas

**Intelligent Scientific Literature Mapping, Mathematical Analysis, and Knowledge Discovery Platform**

Research Atlas is a local-first desktop web application designed for researchers in mathematics, information theory, quantum information theory, computer science, and related scientific fields. It runs directly on your machine with **Bun** and **PostgreSQL**—no Google Sign-In or third-party cloud account login required.

---

## Core Capabilities

- **Research Dashboard**: Live metrics from PostgreSQL, publication year and topic distributions, pinned papers/theorems/questions/reviews, and activity timeline.
- **Publication Library & Multi-Source Import**: Batch PDF upload with page-level text extraction and SHA-256 duplicate detection, live DOI import (Crossref + OpenAlex), live arXiv Atom/PDF import, and manual metadata editing.
- **Structured Scientific & Mathematical Analysis**: Extracts research problems, assumptions, theorems, lemmas, bounds, and equations in KaTeX/LaTeX with page citations, supporting quotations, and explicit provenance labels (*Directly Extracted*, *AI Interpretation*, *AI Hypothesis*, *User Annotation*).
- **Interactive Knowledge Graph**: React Flow visualization across five modes (Citation, Conceptual, Author Collaboration, Theorem Dependency, Topic) with Brandes betweenness centrality, degree centrality, PageRank, community detection, shortest-path tracing, and saved layouts.
- **Topics, Concept Explorer & Semantic/Math Search**: Navigate concept hierarchies and search publications and mathematical formulas using vector embeddings and LaTeX-aware lexical scoring.
- **Paper Comparison Engine**: Side-by-side matrix of research problems, information-theoretic regimes, mathematical models, assumptions, and explicit non-equivalence cautions, with Markdown/CSV/Print-PDF export.
- **Research Discovery & Gap Analysis**: Live discovery across OpenAlex, Crossref, arXiv, and Semantic Scholar, plus cross-paper gap hypothesis generation convertible into Research Projects.
- **Literature Review Generator & AI Research Assistant**: Grounded multi-paper synthesis and Q&A with clickable page citations, inspectable retrieved evidence, and BibTeX/LaTeX/Markdown/DOCX/PDF export.
- **Research Projects & Settings**: Organize papers, concepts, research questions, and experiments without duplicating library records, and export full JSON workspace backups.

---

## Running Locally with Bun

### Prerequisites

1. **[Bun](https://bun.sh/)** (`v1.2+` recommended)
2. **[PostgreSQL](https://www.postgresql.org/)** (`v15+`, running locally or via Docker)
3. A **Gemini API key** (optional for browsing/importing/graphing; required for AI paper analysis, embeddings, gap hypotheses, literature review drafting, and the AI Research Assistant)

### 1. Install dependencies

```bash
bun install
```

### 2. Start PostgreSQL & create the database

Using a local PostgreSQL installation:

```bash
createdb research_atlas
```

Or using Docker:

```bash
docker run --name research-atlas-pg \
  -e POSTGRES_USER=postgres \
  -e POSTGRES_PASSWORD=postgres \
  -e POSTGRES_DB=research_atlas \
  -p 5432:5432 \
  -d postgres:16
```

### 3. Configure environment variables

Copy `.env.example` to `.env` and fill in your local values:

```bash
cp .env.example .env
```

```env
GEMINI_API_KEY="your-gemini-api-key"
PORT=3000

SQL_HOST="127.0.0.1"
SQL_PORT=5432
SQL_USER="postgres"
SQL_PASSWORD="postgres"
SQL_DB_NAME="research_atlas"

SQL_ADMIN_USER="postgres"
SQL_ADMIN_PASSWORD="postgres"

LOCAL_USER_NAME="Local Researcher"
LOCAL_USER_EMAIL="researcher@localhost"
```

### 4. Push the database schema

```bash
bunx drizzle-kit push --config=src/db/drizzle.config.ts
```

### 5. Launch Research Atlas

Start the development server (Express backend + Vite frontend on `http://localhost:3000`):

```bash
bun run server.ts
```

Or using the npm/bun script:

```bash
bun run dev
```

Open **http://localhost:3000** in your browser (or install it as a standalone desktop window via your browser's *"Install app"* / *"Create shortcut"* menu). On first launch, Research Atlas automatically initializes your local workspace with a foundational corpus of information theory and quantum information papers.

---

## Production Build & Scripts

```bash
# Type-check with TypeScript
bun run lint

# Run automated test suite (Vitest)
bun run test

# Build optimized frontend bundle to dist/
bun run build

# Run in production mode serving static dist/ + API on PORT (default 3000)
NODE_ENV=production bun run server.ts
```

---

## Local Storage & Security Notes

- **No External Login**: Runs in direct single-user desktop mode using your local PostgreSQL database.
- **Original PDF Preservation**: Uploaded PDFs are validated (`%PDF-` signature, 25 MB limit) and stored locally under `./storage/pdfs/`.
- **API Keys**: `GEMINI_API_KEY` is read strictly on the server from `.env` and is never exposed to the browser.
- **Data Backup**: Export your entire local research database at any time from **Settings → Export Workspace JSON**.
