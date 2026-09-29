# `src/lib/commerce/commerce.test.ts`

## What This File Is For

This file is the main high-value service test suite for the commerce domain. It is a verification/specification file.

## Why This File Matters

This file teaches what the team believes is risky enough to protect with tests.

It is especially useful for junior developers because it shows:
- how to set up realistic domain scenarios
- which invariants matter most
- how to test services directly without going through the UI or GraphQL

## Key Exports / Main Units

Main units:
- `resetDatabase()`
- `createReadyCheckout(quantity)`
- `getAdminActor()`
- six test cases covering channel rules, stock, checkout completion, payment idempotency, fulfillment transitions, and webhook retries

## How It Works

The suite resets the database before each test by:
1. disconnecting Prisma
2. running `npm run db:push`
3. running `npm run db:seed`

That gives every test a clean, known environment.

Then the helper `createReadyCheckout` builds a reusable "almost ready to complete" checkout by:
- creating a checkout
- adding a line
- setting addresses
- selecting a shipping method
- authorizing a dummy payment

This helper keeps test cases focused on the specific behavior under test.

## How It Connects To Other Files

Inbound:
- `npm test` runs this file via Vitest.

Outbound:
- Calls service functions from `src/lib/commerce`.
- Relies on seeded slugs, SKUs, and credentials from `prisma/seed.ts`.
- Relies on the local DB bootstrap path from `scripts/db-push.ts`.

## Important Design Choices

- Tests target services directly, not the GraphQL layer.
- Database reset is full and deterministic rather than partial or mocked.
- The chosen scenarios focus on correctness hotspots, not broad low-value coverage.

Tradeoff:
- These tests are slower than pure unit tests.
- In return, they exercise more realistic integration between schema, services, and persistence.

## Things A Junior Dev Should Notice

- The test suite is telling you what the system fears most:
  channel mistakes, oversell, duplicate payment effects, invalid order transitions, and webhook retry bugs.
- `getAdminActor()` exists because some service functions enforce permissions directly.
- Seed data is part of the test contract here.

## Code Review Lens

If this file changes in a PR, focus on:
- whether the tests still cover the highest-risk invariants
- whether new flows deserve direct service-level tests too
- whether helpers are hiding important assumptions

Subtle bugs:
- tests passing only because seed data is unusually simple
- adding a new branch in service code without extending this suite
- changing the DB reset flow so tests start bleeding state into each other

## Common Change Scenarios

- Add a new checkout or order rule.
  Also inspect whether an existing helper can build the right setup or needs adjustment.

- Change seed identifiers.
  Also inspect every test that depends on specific slugs or SKUs.

- Add a new payment or webhook behavior.
  Also inspect whether idempotency and retry cases need new coverage.

## Suggested Exercises

- Pick one test and list the business invariant it protects.
- Propose one missing test for a failed refund or canceled fulfilled order.
- Explain why testing services directly is valuable even when GraphQL already exists.

## Observed Facts vs Inference

Observed from code:
- The suite covers six core commerce behaviors and resets the database before each test.
- It uses seeded data and service-level calls rather than GraphQL requests.

Inference / likely intent:
- The team values fast-to-read, high-signal integration-style tests over very granular mocked unit tests for this domain.
