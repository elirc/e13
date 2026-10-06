# e13 commerce upskilling

e13 is a Next.js 16 + Prisma 7 (SQLite through `better-sqlite3`) commerce
back office with a GraphQL Yoga API. This course follows one bounded repair to
its order commands:

- `createFulfillment` now validates request shape (non-empty list, unique line
  ids, positive safe-integer quantities) **before** opening a transaction, and
  refuses orders that are not `UNFULFILLED` / `PARTIALLY_FULFILLED`.
- `refundOrder` compares the requested amount against the *current* captured
  balance once, instead of double-counting historical refunds.
- Idempotency keys are bound to payment, operation kind and amount, in both
  `refundOrder` and `createPaymentTransaction`.

## Reading order

1. [01-CODEBASE-MAP](01-CODEBASE-MAP.md) - which file owns what, and how a request reaches `orders.ts` (25 min)
2. [02-CONCEPTS](02-CONCEPTS.md) - command boundary, minor units, idempotency, RBAC, each in this repo's code (40 min)
3. [03-WORKED-CHANGE](03-WORKED-CHANGE.md) - the real before/after diff (40 min)
4. [04-TESTING-AND-DEBUGGING](04-TESTING-AND-DEBUGGING.md) - the fast harness loop, the Vitest fixture, a failure lab (45 min)
5. [05-PRACTICE](05-PRACTICE.md) - ten exercises, easy to hard, each with a Check (2-3 h)
6. [06-SOLUTIONS-AND-REVIEW](06-SOLUTIONS-AND-REVIEW.md) - solutions plus a senior review of what is still wrong (45 min)
7. [07-TRACE-LAB](07-TRACE-LAB.md) - one GraphQL mutation, boundary by boundary (25 min)
8. [VERIFICATION](VERIFICATION.md) - what was actually run, and what it proves (15 min)

## Two ways to run things

| Loop | Needs | Time | Covers |
|---|---|---|---|
| **Harness loop** - `node --test` files you copy from 04/05 | Node 22.13+ only; no `npm ci` | under 1 s | pre-transaction guards, RBAC, money helpers - the *real* source, loaded from `src/` |
| **Integration loop** - `npx vitest run src/lib/commerce/commerce.test.ts` | `npm ci`, `npx prisma generate` | ~4 min (229 s recorded) | real commands against a throwaway SQLite database |

Start every exercise in the harness loop when you can. Use the integration
loop to prove that rows did or did not change.

## Prerequisites

TypeScript, `async`/`await`, and enough SQL to know what a transaction is. No
Prisma experience is assumed. Node 22.x (the recorded runs used 22.16.0) and
npm 10.x. No external database: the Vitest fixture builds its own SQLite file
under your temp directory.

## The code this course is about

- [`src/lib/commerce/orders.ts`](../src/lib/commerce/orders.ts) - `completeCheckout`, `createFulfillment`, `cancelOrder`, `refundOrder`, `listOrders`
- [`src/lib/commerce/webhooks.ts`](../src/lib/commerce/webhooks.ts) - `createPaymentTransaction`, webhook enqueue/delivery
- [`src/lib/rbac.ts`](../src/lib/rbac.ts) - `hasPermission` / `assertPermission`
- [`src/lib/commerce/commerce.test.ts`](../src/lib/commerce/commerce.test.ts) - the 11 integration tests
- [`prisma/schema.prisma`](../prisma/schema.prisma) and [`prisma/seed.ts`](../prisma/seed.ts) - the data
- [`original/`](original/) - byte-exact copies of `orders.ts`, `webhooks.ts` and `commerce.test.ts` **before** the change

`original/` is a reference copy, not runnable project code. `vitest.config.ts`
excludes `**/astraupskill/**` and `tsconfig.json` excludes
`astraupskill/original`, so neither Vitest nor `tsc` picks it up (see 04 for
why that matters).

## Glossary

| Term | Meaning here |
|---|---|
| **Command** | One exported function that changes state (`createFulfillment`, `refundOrder`). Its first lines are the boundary where validation belongs. |
| **Minor units** | Money as whole integers of the smallest currency unit - 100 means $1.00. |
| **Captured amount** | `Payment.amountCaptured`. Each refund decrements it (`orders.ts:606-615`), so it *is* the remaining refundable balance. |
| **Idempotency key** | A caller-supplied string identifying one attempt, so a retry returns the first result instead of acting twice. Stored on `PaymentTransaction.idempotencyKey` (`@unique`). |
| **Identity binding** | Comparing the stored transaction's payment, kind and amount with the new request before treating a key match as a replay. |
| **Replay** | A retry whose key and identity match: return the stored result, write nothing. |
| **TOCTOU** | Time-of-check to time-of-use: you check a row, then act on it, and something changed in between. |
| **Reservation** | A `StockReservation` row holding stock for a checkout, then for an order; fulfillment consumes it. |
| **Baseline restore** | The fixture copies a seeded SQLite file back into place before each test. |

## What this change does not claim

No live payment provider, no browser, no HTTP server run, no crash-consistency
proof, and no cross-process idempotency guarantee for two simultaneous
first-uses of the same key. The admin order forms are also still broken (they
call the commands without an actor - see 06). Details are in
[VERIFICATION](VERIFICATION.md).
