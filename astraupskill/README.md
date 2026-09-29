# e13 commerce upskilling

A bounded repair to a Next.js + Prisma commerce service: fulfillment input is
validated before anything is written, the refund balance rule is corrected, and
idempotency keys are bound to the request they belong to.

## Reading order

1. [01-CODEBASE-MAP](01-CODEBASE-MAP.md) - which file owns what (20 min)
2. [02-CONCEPTS](02-CONCEPTS.md) - command boundary, minor units, idempotency (30 min)
3. [03-WORKED-CHANGE](03-WORKED-CHANGE.md) - the actual before/after code (40 min)
4. [04-TESTING-AND-DEBUGGING](04-TESTING-AND-DEBUGGING.md) - the fixture, and a failure lab (40 min)
5. [05-PRACTICE](05-PRACTICE.md) - exercises with a runnable skeleton (90 min)
6. [06-SOLUTIONS-AND-REVIEW](06-SOLUTIONS-AND-REVIEW.md) - the answers, with code (30 min)
7. [07-TRACE-LAB](07-TRACE-LAB.md) - one command, boundary by boundary (20 min)
8. [VERIFICATION](VERIFICATION.md) - what was actually run, and what it proves (15 min)

Total: about four and a half hours, plus a seven-minute test run each time you
execute the suite.

## Prerequisites

TypeScript, `async`/`await`, and enough SQL vocabulary to know what a
transaction is. You do **not** need Prisma experience; the snippets are
explained. You need Node 22.x and npm 10.x. No external database: the test
fixture creates its own SQLite file under your temp directory.

## The code this course is about

- [`src/lib/commerce/orders.ts`](../src/lib/commerce/orders.ts) - `createFulfillment`, `refundOrder`
- [`src/lib/commerce/webhooks.ts`](../src/lib/commerce/webhooks.ts) - `createPaymentTransaction` (idempotency identity)
- [`src/lib/commerce/commerce.test.ts`](../src/lib/commerce/commerce.test.ts) - the 11 production-flow tests
- [`prisma/schema.prisma`](../prisma/schema.prisma) and [`prisma/seed.ts`](../prisma/seed.ts) - the data
- [`original/`](original/) - byte-exact copies of the same files **before** the change

`original/` is a reference copy, not runnable project code. `vitest.config.ts`
excludes `**/astraupskill/**` so Vitest cannot collect the archived test file
that lives there; without that exclude, `npm test` would run the old fixture
and reseed your development `dev.db`.

## Glossary

| Term | Meaning here |
|---|---|
| **Command** | One public function that changes state (`createFulfillment`, `refundOrder`). Its boundary is where validation belongs. |
| **Minor units** | Money as whole integers of the smallest currency unit - 100 means $1.00. No floats, so no rounding drift. |
| **Captured amount** | `payment.amountCaptured`: money actually taken. Each refund decrements it, so it *is* the remaining refundable balance. |
| **Idempotency key** | A caller-supplied string identifying one attempt, so a retry returns the first result instead of charging twice. |
| **Identity binding** | Storing the key *with* its payment, kind and amount, so the same key cannot be reused for a different operation. |
| **Replay** | A retry that matches an existing key and identity: return the stored receipt, write nothing. |
| **TOCTOU** | Time-of-check to time-of-use: you check a row, then act on it, and something changed in between. |
| **Reservation** | Stock held for an order line in one warehouse; fulfillment consumes it. |
| **Baseline restore** | The fixture copies a seeded SQLite file back into place between tests, so each test starts from identical data. |

## What this change does not claim

No live payment provider, no browser, no HTTP server, no crash-consistency
proof, and no cross-process idempotency guarantee for two simultaneous
first-uses of the same key. Those limits are stated again, with reasons, in
[VERIFICATION](VERIFICATION.md).
