# Data Sources and Provenance

## Rules

1. The application never invents a company, a figure, an event or a source. Missing values are `null` in the API and shown as "Unavailable" in the UI.
2. A fact is only shown as verified when `verificationStatus` says so. Default for every row is `UNVERIFIED`.
3. A source row is created only for a URL that a person has actually checked. This feature adds no source rows and no startups.
4. Conflicting claims are all kept and flagged (`claimGroups[].conflicting`). Nothing is silently resolved.
5. Source URLs are untrusted input. They are validated (https only, no credentials, no loopback, private, link local or reserved hosts, length limits), canonicalised for duplicate detection, and never fetched by the server. Links render only for `https:` URLs, with `rel="noopener noreferrer nofollow"`. No logos or remote images are rendered.

## Source taxonomy

`NEWS`, `COMPANY_BLOG`, `FILING`, `POSTMORTEM`, `INTERVIEW`, `DATABASE`, `OTHER`. Verification statuses: `UNVERIFIED`, `PARTIALLY_VERIFIED`, `VERIFIED`, `DISPUTED`. Event types: `FOUNDED`, `FUNDING`, `LAUNCH`, `PIVOT`, `ACQUISITION`, `LAYOFFS`, `SHUTDOWN`, `OTHER`, with a scope of `COMPANY` or `PRODUCT` and a date precision of `DAY`, `MONTH` or `YEAR`.

## What is and is not verified

| Item | Status |
|---|---|
| Seed companies (Quibi, Juicero, Beepi, Homejoy, Fast, Theranos, MoviePass, Color Labs, Fab.com, Secret) | Real, widely reported failures. Funding amounts, years and narratives in `prisma/seed.ts` carry no citation and were NOT checked against sources. All are `UNVERIFIED`. |
| Failure reasons and lessons | Written for the seed. Unsourced. The UI says so. |
| `outcome` | Backfilled from the legacy `status` text by the migration. Not evidence based. |
| Industry, business model type, funding stage | Mapped from free text by rules. Can be wrong. |
| Country, audience, revenue model, technologies, aliases, founders, events, sources | Empty until someone adds sourced data. |
| Embeddings | None are stored. Nothing populates them yet. |

`prisma/seed.ts` starts with `deleteMany` calls. Never run it against a database holding curated intelligence data.

## Completeness score

`completenessScore = defined fields / 12` over description, industry, business model type, revenue model, target audience, country, funding stage, funding raised, founded year, outcome, website and sources (at least one). Equal weights. `UNKNOWN` enums count as undefined. It measures how much is recorded, not whether it is correct.

## Third parties

- No scraper, crawler or external data feed exists in this repository.
- With `EMBEDDING_PROVIDER=openai`, the idea text submitted to the match endpoint is sent to the configured embedding host. Users are not currently shown a notice in the UI, and no consent flag exists. Keep the provider off unless that is acceptable. Each call is recorded in `AIUsage` (no text, no key).
- Adding data: write sourced rows through a reviewed script or admin process (not built here). Validate with `validateSourceInput`.
