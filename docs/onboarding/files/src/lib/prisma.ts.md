# `src/lib/prisma.ts`

## What This File Is For

This file creates and exports the shared Prisma client used by the app. It is an infrastructure adapter.

## Why This File Matters

It is small, but very important:
- every data-accessing part of the app depends on it
- it shows how the repo connects Prisma 7 to SQLite through a driver adapter
- it demonstrates the common "single client in development" pattern

## Key Exports / Main Units

- `prisma`: the shared Prisma client instance
- `createPrismaClient()`: local factory for building the client with the SQLite adapter

## How It Works

The file:
1. Imports the Better SQLite adapter.
2. Creates a `PrismaClient` configured with that adapter.
3. Reuses a single global instance in development to avoid creating many clients during hot reload.

Observed from code:
- It reads the database URL from `env`.
- It logs warnings and errors in development, but only errors otherwise.

## How It Connects To Other Files

Inbound:
- Nearly every service, resolver, and page imports `prisma`.

Outbound:
- Depends on `src/lib/env.ts` for configuration.
- Depends on the generated Prisma client produced from `prisma/schema.prisma`.

## Important Design Choices

- Using the adapter explicitly is required by the Prisma 7 setup in this repo.
- Caching the client on `globalThis` is a common Next.js development pattern.

Tradeoff:
- This keeps local development stable, but it also means developers should treat this as a singleton infrastructure dependency, not something to create ad hoc in other files.

## Things A Junior Dev Should Notice

- This file is intentionally boring. That is a good thing for infrastructure.
- If you ever feel tempted to instantiate a new Prisma client in a random file, start here and ask why.
- Changes here affect the entire application.

## Code Review Lens

Focus on:
- connection lifecycle correctness
- environment handling
- whether logging and adapter configuration are appropriate for the deployment model

Subtle bugs:
- creating multiple clients under hot reload
- changing the adapter without updating the rest of the local bootstrap story
- introducing per-request client creation

## Common Change Scenarios

- Move from SQLite to another database.
  Also inspect `scripts/db-push.ts`, `prisma.config.ts`, and any assumptions in tests.

- Add query logging for debugging.
  Also think about production noise and sensitive data exposure.

## Suggested Exercises

- Explain why a singleton Prisma client matters more in a Next.js dev server than in a one-shot script.
- Trace three files that depend on `prisma` and describe the very different kinds of work they do with it.

## Observed Facts vs Inference

Observed from code:
- The app uses `PrismaBetterSqlite3`.
- The Prisma client is cached globally in non-production environments.

Inference / likely intent:
- The team optimized for local reliability and compatibility with Prisma 7's adapter requirements.
