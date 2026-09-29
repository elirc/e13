# `scripts/db-push.ts`

## What This File Is For

This file is a local database bootstrap script. It is an operational/setup script, not runtime application logic.

## Why This File Matters

It is important because it explains an unusual part of the repository setup:
- local schema application is not delegated entirely to `prisma db push`
- instead, the script generates SQL from the schema and applies it directly to SQLite

That tells a junior developer something useful: infrastructure constraints sometimes force pragmatic tooling choices.

## Key Exports / Main Units

This file has no exports. It is executed as a script.

Important units:
- `resolveSqlitePath(databaseUrl)`
- top-level script flow that deletes the old DB, generates SQL, and executes it

## How It Works

The script:
1. loads environment variables
2. resolves the SQLite file path from `DATABASE_URL`
3. ensures the directory exists
4. deletes the current database and SQLite sidecar files
5. runs `prisma migrate diff --from-empty --to-schema ... --script`
6. opens the SQLite file with `better-sqlite3`
7. executes the generated SQL

This means `npm run db:push` is effectively a fresh local schema rebuild, not an in-place migration workflow.

## How It Connects To Other Files

Inbound:
- `package.json` points `db:push` at this script.
- Tests call `npm run db:push` before reseeding.

Outbound:
- Depends on `prisma/schema.prisma`.
- Works with `prisma/seed.ts` to create a fully runnable local environment.

## Important Design Choices

- The script is destructive by design for local development convenience.
- It uses SQL generated from the Prisma schema rather than maintaining handwritten SQL.

Tradeoff:
- This is simple and reliable for a local demo/test database.
- It would not be the right production migration strategy.

## Things A Junior Dev Should Notice

- Do not assume "db push" here means the same thing it means in every Prisma project.
- This script resets the database file.
- Test speed and local repeatability were clearly prioritized over preserving local data.

## Code Review Lens

Focus on:
- whether the script still targets the right database path
- whether it remains clearly local-development oriented
- whether changes accidentally make it unsafe or confusing in other environments

Subtle bugs:
- resolving the wrong path and deleting the wrong file
- silently assuming every `DATABASE_URL` is SQLite
- drifting from the Prisma schema generation flow

## Common Change Scenarios

- Move to a non-SQLite database.
  Also inspect `src/lib/prisma.ts`, `prisma.config.ts`, tests, and local setup docs.

- Preserve local data instead of resetting.
  Also think about whether tests and onboarding rely on the fresh-reset behavior.

## Suggested Exercises

- Explain why this script deletes `-journal`, `-wal`, and `-shm` files.
- Compare this approach with a true migration history approach and list one benefit and one downside.

## Observed Facts vs Inference

Observed from code:
- The script deletes the local SQLite database and recreates schema from generated SQL.

Inference / likely intent:
- The team chose a pragmatic local workflow because the default Prisma behavior was not the best fit for this setup.
