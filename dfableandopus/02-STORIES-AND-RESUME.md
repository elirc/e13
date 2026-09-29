# Stories, resume bullets and the spoken summary

## Story 1: the duplicate fulfillment line

**Situation.** A Next.js 16 and Prisma 7 commerce service owned checkout, orders, fulfillment and refunds over SQLite. Fulfillment was the highest-risk command because it is the one that permanently decrements physical stock.

**Task.** Audit the order command path for correctness defects and fix what I found, with tests that prove the fix.

**Action.** Reading `createFulfillment` in `src/lib/commerce/orders.ts`, I saw that the caller supplies an array of lines and the function validated each entry inside a loop, in isolation: `remaining = orderLine.quantity - orderLine.quantityFulfilled`, reject if the requested quantity exceeds it. Nothing compared the entries to each other. Two array entries naming the same `orderLineId` with quantity 1 each, against a line with 1 unit remaining, both pass, and then the write loop runs twice: two `stock.update` decrements, two `StockMovement` rows of type `FULFILL`, and `quantityFulfilled` incremented twice. I wrote the failing test first, and it failed by succeeding. The fix is a `Set<string>` of seen ids accumulated before `prisma.$transaction` is called at all, because uniqueness needs no database read, so it belongs outside the transaction.

**Result.** The duplicate now returns `INVALID_INPUT` with status 400 and writes nothing. The test at `src/lib/commerce/commerce.test.ts:277-297` does not merely assert the rejection; it snapshots the order with its lines, stock reservations and fulfillments into JSON before and after and asserts deep equality, so a partial write would fail it. The delivered suite is 11 tests in one file and all 11 pass.

## Story 2: the refund balance that double-counted

**Situation.** A legitimate second refund against a partly refunded payment was being rejected.

**Task.** Decide whether the guard was wrong or the model was.

**Action.** The guard summed the order's historical refunds into the requested amount and compared the total against `payment.amountCaptured`. I followed the write path rather than trusting the read: the same function computes `newCapturedAmount = payment.amountCaptured - amount` and persists it (`src/lib/commerce/orders.ts:606-615`). So the historical refunds were already subtracted, and adding them back counted them twice. Instead of adjusting the arithmetic I wrote the invariant down first, "`amountCaptured` is the remaining refundable balance", and then the guard fell out as one comparison: reject when the balance is at or below zero, or when the requested amount exceeds it (`src/lib/commerce/orders.ts:570-572`).

**Result.** A captured 100 now refunds 40 and then 60, leaving the balance at 0 and the payment status `REFUNDED`, asserted at `src/lib/commerce/commerce.test.ts:322-327`. The destructive running total keeps its history in the `Refund` rows, so nothing is lost.

## Story 3: the test count that was not real

**Situation.** The repository shipped a byte-identical pre-change copy of the code under `astraupskill/original/` so learners could diff it. The recorded evidence claimed 17 passing tests across 2 files.

**Task.** Confirm the number before it went into a report.

**Action.** The second file was the archived copy, which Vitest's default `include` was collecting. That was not just an arithmetic problem. The archived test calls `execSync("npm run db:push")` and `db:seed` against the project's own `DATABASE_URL`, which the `.env` sets to `file:./dev.db`, so a plain `npm test` was capable of pushing schema to and reseeding the developer's own database. I added `"**/astraupskill/**"` to the Vitest `exclude` in `vitest.config.ts`, and then found `npx tsc --noEmit` was failing for the same reason with two `TS2558` errors from the archived test file, so `"astraupskill/original"` went into the TypeScript `exclude` as well.

**Result.** `npm test` reports `Test Files 1 passed (1) / Tests 11 passed (11)` in 229 seconds, and `dev.db`'s modification time is unchanged after the run, which is the proof that the developer database was not touched. Typecheck went from exit 2 to exit 0 and lint reports no findings.

## Resume bullets

- Eliminated a stock over-consumption defect in a Prisma-backed fulfillment command by adding cross-line uniqueness validation ahead of the transaction, and pinned it with a before/after snapshot test asserting the order, its lines, reservations and fulfillments are byte-identical after a rejected request.
- Corrected a refund balance rule that double-counted historical refunds against a destructively decremented captured amount, restoring sequential partial refunds (100 to 60 to 0) and the terminal `REFUNDED` payment status.
- Bound payment idempotency keys to the payment id, transaction kind and amount, returning HTTP 409 `IDEMPOTENCY_CONFLICT` on mismatched reuse and replaying the stored receipt with zero writes on an exact match.
- Removed a test-harness hazard in which a plain `npm test` could push schema to and reseed the developer SQLite database, by excluding an archived reference copy of the suite from Vitest and TypeScript; corrected the reported test count from 17 to the real 11 and took `tsc --noEmit` from 2 errors to 0.

## 60-second spoken summary

"This is a commerce back end on Next.js 16 with Prisma over SQLite. It owns checkout, orders, fulfillment and refunds, and the command surface is exposed over a GraphQL endpoint at `/api/graphql`. I audited the order commands and fixed three correctness defects. The first was fulfillment accepting the same order line twice in one request, because each line was validated in isolation, so one unit of stock could be consumed twice. The second was the refund guard adding historical refunds to the requested amount and comparing that against the captured amount, which the same code already decrements on every refund, so a valid second refund was rejected. The third was an idempotency key that was looked up but not bound to anything, so a key could be replayed against a different payment or amount. Each fix is one boundary decision and each is covered by a test in an 11-test suite that runs against a fresh temporary SQLite database and restores a seeded baseline between cases. The one thing I would not claim is cross-process concurrency safety: the idempotency helper still reads then inserts, and I have the unique index and the `P2002` pattern written up as the next change."

## What I would do next

1. Make `createPaymentTransaction` in `src/lib/commerce/webhooks.ts:68-94` insert-first and catch Prisma's `P2002` against the existing `idempotencyKey String @unique` index (`prisma/schema.prisma:643`), with the recovery read on a fresh connection because a constraint violation aborts the enclosing transaction.
2. Reconcile the two return shapes of `refundOrder`: the replay branch returns an order including refunds and payments, while the normal path assembles its result separately, and no test asserts they match.
3. Revisit `listOrders` in the GraphQL layer, which still has global permission behavior with no separate channel filter.
4. Work the three scripted breakages in `astraupskill/04-TESTING-AND-DEBUGGING.md`, especially the third, where moving the order state check outside the transaction breaks no test at all, and the exercise is to say what test would catch it.
