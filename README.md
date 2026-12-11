# Bowling tournament tracker

A small Next.js + TypeScript + SQLite app with plain forms and one standings table.

## Run

Use Node.js 24 or newer:

```sh
npm ci
npm run dev
```

Open http://localhost:3000. Create a tournament, add bowlers, then enter scores. To change a score, submit the same bowler and game with a new value. Leave the score blank to delete it. Zero is a valid score. Use Edit/Delete in the report to manage bowlers.

The report filters by tournament, name, lane, and total-pin range. Click **Filter report** to run the SQL query. Its statistics describe the matching bowlers. Scores are completed-game totals from 0 to 300; no handicaps or frame scoring. Places are calculated within the filtered report, with ties sharing a place.

## Database tables

The schema is created in `lib/db.ts`. The app uses `@libsql/client` with a local SQLite file at `data/bowling.sqlite` by default. Set `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` to use a remote Turso libSQL database instead.

| Table | What one row represents | Columns |
| --- | --- | --- |
| `tournaments` | One tournament | `id` (primary key), `name`, `venue`, `date`, `games` (1–6) |
| `bowlers` | One bowler's entry in one tournament | `id` (primary key), `tournament_id` (foreign key), `name`, `lane` (1–99) |
| `scores` | One completed game for one bowler entry | `bowler_id` (foreign key), `game` (1–6), `score` (0–300) |

A primary key uniquely identifies a row. A foreign key refers to a row in another table.

- `bowlers.tournament_id` refers to `tournaments.id`: one tournament can have many bowler entries.
- `scores.bowler_id` refers to `bowlers.id`: one bowler entry can have many game scores.
- The scores primary key is the pair `(bowler_id, game)`. For example, bowler 7 can have only one score for game 2. Saving that pair again updates the score.
- Deleting a bowler automatically deletes their scores (`ON DELETE CASCADE`). The schema also cascades tournament deletion to its bowlers, although the app has no tournament-delete form.
- A person playing in two tournaments has two separate bowler entries. This keeps the schema small without a separate people/registration table.

Example: tournament 1 is “Friday Open”; bowler entry 7 is Alex in tournament 1, lane 3; score `(7, 2, 180)` means Alex scored 180 in game 2. Totals and averages are calculated from score rows rather than stored redundantly. A missing score has no row; a zero score has a row with `score = 0`.

## Course requirements and code

| Requirement | Where it is implemented |
| --- | --- |
| Insert, update, delete in one main table | Bowler forms in `app/tracker.tsx`; SQL in `app/api/tracker/route.ts` |
| Filtered report and summary statistics | Parameterized JOIN/GROUP BY/HAVING query in `app/api/report/route.ts` |
| Database-driven dropdowns | Tournament, bowler, and lane choices come from database records |
| SQL injection protection | User values are bound to `?` placeholders through `execute({ sql, args })` |
| Indexes | `bowlers_tournament` supports tournament filtering; the scores composite primary-key index supports joining and updating scores |
| Transactions | Each write is an atomic SQL statement; `snapshot()` uses a read transaction for its three table reads |

`snapshot()` uses `batch([...], "read")` for a single read transaction, with SDK-managed commit/rollback. The local-file connection enables WAL and a five-second busy timeout; the app does not configure those settings on the remote service. libSQL serializes writes and supports consistent read transactions. Concurrent edits of the same score use last-write-wins; there is no version check.

## Deployment

Select a **libSQL** database in Turso, then set the server-only variables `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` in `.env.local` for local development and in the Vercel project's Production environment variables. Import this repository into Vercel as a Next.js project using Node.js 24 and deploy. Redeploy after changing production environment variables.

Tables and indexes are created automatically on the first database request. Cloud records are separate from the local database; existing records are not uploaded automatically. Vercel requires remote credentials rather than falling back to local storage. Never commit database tokens or `.env.local`.

To build and run locally:

```sh
npm run build
npm start
```

For a local database, set `DATABASE_PATH` to change its file location. The app has no login: everyone who can access it can edit records.

## Verification and AI assistance

Production build/TypeScript checks and `node scripts/smoke-test.mjs` verify the server page, CRUD, score bounds, zero/blank scores, SQL filtering/statistics, cascading deletion, persisted reads, and origin checks. The smoke test forces a separate local database even when cloud credentials are configured. A live Turso connection, Vercel deployment, browser interaction, and Docker execution have not been checked here.

OpenAI Codex assisted with the code, schema, reporting query, simplification, and documentation. The student should review and understand the code, document their own changes and verification, and explain AI assistance in the required demo.

References: the installed Next.js guides in `node_modules/next/dist/docs/`, [Turso TypeScript client](https://docs.turso.tech/sdk/ts/reference), [SQLite isolation](https://www.sqlite.org/isolation.html), and [SQLite indexes](https://www.sqlite.org/queryplanner.html).
