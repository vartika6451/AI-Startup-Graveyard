# 🪦 Startup Graveyard
### Failure Intelligence & Due Diligence Canva



> Most startup tools celebrate success stories. This one studies the dead, so you don't join them.

Startup Graveyard is a full-stack analytical platform that compares new startup ideas with a small database of historical startups. Submit an idea and get back a keyword based heuristic report (not a trained model and not an LLM): similar stored startups, recorded failure reasons, rule based risk scores and suggested pivots. Scores are rough indicators. They are not predictions.

**Built for:** founders and analysts who want a structured starting point for research. The output does not replace due diligence.

---

## What It Does

| Feature | Description |
|---|---|
| **Failure Intelligence** | Matches your idea against stored startups by keyword overlap. The stored facts are mostly unsourced (see `docs/DATA_SOURCES.md`) |
| **Risk Scoring** | Heuristic keyword scores for timing, competition, operations and unit economics. Not validated |
| **Pattern Recognition** | Lists recorded failure reasons of the stored startups |
| **Market Timing Analysis** | Static trend table. Not live market data |
| **Pivot Recommendations** | Templated suggestions chosen by keyword rules |
| **Analysis History** | Persists all submitted analyses for later review and comparison |

---

## Startup Intelligence Engine (Feature 01)

Dashboard page `/dashboard/intelligence` and the API under `/api/startups/**` and `/api/intelligence/**`: filtered full text search, similar startups for an idea (weighted, explainable, lexical by default), competitor classification with reasons, business model and outcome views, evidence and source display, side by side comparison with CSV export, saved comparisons and search history.

**Status: implemented but not compiled or run.** The sandbox that wrote it had no npm registry, Postgres or browser. Only `npm test` ran. The pure engine and services are unit tested. The Prisma adapters, route handlers, React page and the SQL migration were never type checked, built, applied or exercised. Expect to fix compile errors on first `npm run build`. PDF export is not implemented. The 10 seed startups are unsourced and marked `UNVERIFIED`. Similarity does not predict failure.

Docs: [audit](docs/STARTUP_INTELLIGENCE_AUDIT.md), [architecture](docs/STARTUP_INTELLIGENCE_ARCHITECTURE.md), [matching methodology](docs/STARTUP_MATCHING_METHODOLOGY.md), [data sources](docs/DATA_SOURCES.md), [API](docs/STARTUP_INTELLIGENCE_API.md), [testing](docs/STARTUP_INTELLIGENCE_TESTING.md).

---

## Predictive Risk Engine (Feature 02)

Dashboard page `/dashboard/risk` and the API under `/api/risk-assessments/**`, `/api/risk-signals/**` and `/api/startups/:id/risks`. Scores an idea from 0 to 100 across eight dimensions (market, product, business model, competition, financial, execution, technology, regulatory), with confidence, completeness, signals, recommendations, historical comparison, what-if scenarios (labelled hypothetical), six dependency-free SVG charts, explanations with citations and a PDF report. The score is a heuristic index, not a probability of failure, and is not calibrated.

**Status: implemented but mostly not compiled or run.** `npm test` passes (276 tests, 270 pass, 6 skipped DB tests). `tsc`, `eslint`, `next build`, `prisma generate`, the migration, the database tests and any browser test have not been run. An optional language model (`RISK_LLM_PROVIDER`) is off by default and never changes a score.

Docs: [report](docs/RISK_ENGINE_REPORT.md), [architecture](docs/RISK_ENGINE_ARCHITECTURE.md), [methodology](docs/RISK_ENGINE_METHODOLOGY.md), [API](docs/RISK_ENGINE_API.md), [security](docs/RISK_ENGINE_SECURITY.md), [testing](docs/RISK_ENGINE_TESTING.md).

---

## Tech Stack

| Layer | Technology | Why |
|---|---|---|
| Framework | Next.js 15 (App Router) | File-system routing + serverless API routes in one codebase |
| UI | React 19 | Concurrent rendering, server components, context-driven state |
| Styling | Tailwind CSS v4 | Utility-first, zero config files, native CSS variables |
| Database | PostgreSQL + Prisma ORM | Relational data model with type-safe auto-generated query client |
| Charts | Recharts | SVG-based, React-native chart components |
| Language | TypeScript | Static type safety across DB queries, API contracts, and UI props |

---

## Architecture

```
┌─────────────────────────────────────────┐
│           Client Tier (UI)              │
│  Landing · Dashboard · Idea Canvas      │
│  Database Explorer · Settings           │
└────────────────┬────────────────────────┘
                 │ HTTP / JSON API
┌────────────────▼────────────────────────┐
│         Service Tier (Logic)            │
│  API Routes · Classification Engine     │
│  Risk Evaluator · Pivot Generator       │
└────────────────┬────────────────────────┘
                 │ Prisma ORM
┌────────────────▼────────────────────────┐
│         Database Tier                   │
│  PostgreSQL · Startups · Failures       │
│  Lessons · Market Trends · Analyses     │
└─────────────────────────────────────────┘
```

The analytics engine at the core extracts keyword patterns from submitted ideas, queries stored startups, computes risk percentages with heuristic scoring and picks templated pivot suggestions, all server side. No AI model is called.

---

## Database Schema

Core models:

- **`Startup`**: company name, category, funding raised, legacy status, plus typed outcome and verification fields
- **`FailureReason`**: causes linked to each startup (one-to-many)
- **`LessonLearned`**: takeaways per startup
- **`MarketTrend`**: industry growth rates used for timing analysis
- **`StartupAnalysis`**: persisted records of user-submitted idea analyses
- Startup Intelligence Engine tables: `startupAliases`, `startupFounders`, `startupSources`, `startupEvents`, `startupEmbeddings`, `startupComparisons`, `searchHistory`

Cascade deletes are configured throughout: removing a startup cleans up all associated failure reasons and lessons automatically.

---


## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start dev server with Turbopack hot-reload |
| `npm run build` | Compile optimized production bundle |
| `npm run start` | Run the production server |
| `npx prisma db push` | Sync schema changes to database |
| `npx prisma db seed` | Load historical failure seed data |
| `npx prisma studio` | Open visual database explorer |

---

## Project Structure

```
startup-graveyard/
├── prisma/
│   ├── schema.prisma          # Database schema & relationships
│   ├── migrations/            # Auto-generated migration history
│   └── seed.ts                # Historical startup failure data
├── src/
│   ├── app/
│   │   ├── page.tsx           # Landing page
│   │   ├── dashboard/         # Dashboard, explorer, settings
│   │   └── api/               # Serverless API route handlers
│   └── lib/
│       ├── db.ts              # Prisma client + connection pooling
│       ├── services/
│       │   └── analytics.ts   # Risk scoring & classification engine
│       └── context/           # Theme and global state providers
└── .env.example
```

---

## How a Full Analysis Works

1. User submits a startup idea via the Idea Canvas
2. The API route extracts industry signals and keyphrases
3. The analytics engine queries the database for historical analogues
4. Risk scores are computed across dimensions (timing, competition, operations)
5. Failure patterns are surfaced from matching companies
6. A pivot recommendation is generated based on current market conditions
7. The full analysis is returned to the client and persisted in `StartupAnalysis`

---

## Contributing

1. Fork the repository
2. Create a feature branch: `git checkout -b feature/your-feature`
3. Commit your changes: `git commit -m 'add your feature'`
4. Push and open a pull request

When adding new startup failure data to the seed file, please include: company name, founding year, shutdown year, funding raised, failure reasons, and cited sources.

---

## License

MIT, see [LICENSE](LICENSE) for details.
