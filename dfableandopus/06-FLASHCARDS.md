# Flashcards

Thirty-six cards. Cover the right column.

| Question | Answer |
|---|---|
| Which file owns fulfillment and refund transitions? | `src/lib/commerce/orders.ts` |
| Which file owns payment transaction identity and webhook delivery? | `src/lib/commerce/webhooks.ts` |
| What does `src/lib/commerce/index.ts` contain? | Five `export *` lines re-exporting catalog, checkout, helpers, orders and webhooks |
| What is the single HTTP entry point? | `POST /api/graphql`, served by graphql-yoga in `src/app/api/graphql/route.ts` |
| What is the error type and its three constructor arguments? | `AppError(message, code, status)`, `src/lib/errors.ts:1-10` |
| Default status if you omit it when constructing an `AppError`? | 400 |
| Code and status for a duplicate `orderLineId` in one fulfillment request? | `INVALID_INPUT`, 400 |
| Code and status when a fulfillment names a line from a different order? | `NOT_FOUND`, 404 |
| Code and status when the chosen warehouse holds no reservation for the variant? | `INSUFFICIENT_STOCK`, 409 |
| Code and status when the order is not `UNFULFILLED` or `PARTIALLY_FULFILLED`? | `INVALID_INPUT`, 409 |
| Code and status when a refund key is reused with a different amount? | `IDEMPOTENCY_CONFLICT`, 409 |
| Code and status for a null actor on any order command? | `FORBIDDEN`, 403 |
| Which collection prevents the duplicate-line defect? | `seenLineIds`, a `Set<string>` built at `src/lib/commerce/orders.ts:266-275` |
| Why is the uniqueness check outside the transaction? | It needs no database read, so a malformed request never opens a transaction |
| What predicate rejects a fractional fulfillment quantity? | `!Number.isSafeInteger(line.quantity) || line.quantity <= 0` |
| What did the old per-line check compare against? | `remaining = orderLine.quantity - orderLine.quantityFulfilled`, per entry, with no cross-entry comparison |
| One-sentence invariant for `payment.amountCaptured` | It is the remaining refundable balance |
| The corrected refund balance guard, verbatim | `if (payment.amountCaptured <= 0 || amount > payment.amountCaptured)` |
| What was wrong with the old refund guard? | It added historical refunds to the requested amount, double-counting, because the same path already decrements `amountCaptured` |
| Which three fields bind an idempotency key to a transaction? | `paymentId`, `kind`, `amount` |
| Does a valid refund replay write anything? | No. It returns `tx.order.findUniqueOrThrow` with refunds and payments included, `src/lib/commerce/orders.ts:561-567` |
| Why must the replay check precede the balance check? | A full-balance replay would otherwise hit `amountCaptured <= 0` and return `INVALID_REFUND` instead of the stored receipt |
| Which schema line makes the idempotency key unique? | `prisma/schema.prisma:643`, `idempotencyKey String @unique` |
| What is the known concurrency hole in `createPaymentTransaction`? | `findUnique` then `create`, so two processes can both attempt the insert; the unique index surfaces a raw `P2002` |
| Why can the `P2002` recovery read not use the same transaction? | A constraint violation aborts the enclosing transaction, so the re-read needs a fresh connection |
| How is the terminal order status computed after fulfillment? | Re-read the order inside the transaction, then `lines.every(line => line.quantityFulfilled >= line.quantity)`, `src/lib/commerce/orders.ts:403-409` |
| What `StockMovementType` does fulfillment record? | `FULFILL`, with `quantityDelta: -consume` |
| What happens to a reservation that is fully consumed? | It is deleted; a partly consumed one is updated to `quantity - consume` |
| Which two columns does fulfillment decrement on a `Stock` row? | `allocated` and `quantity` |
| Which permission do order commands require? | `manage_orders` |
| In `hasPermission`, what does an empty `channelAccess` list mean? | Access to all channels, `src/lib/rbac.ts:74` |
| Which role bypasses the channel check outright? | `INSTANCE_ADMIN` |
| What is the request body size limit at the GraphQL edge, and its code? | 25,000 characters, `QUERY_TOO_COMPLEX`, `src/app/api/graphql/route.ts:27-40` |
| How many tests are in the delivered suite, and in how many files? | 11 tests, one file, `src/lib/commerce/commerce.test.ts` |
| Why was 17 the wrong count? | Vitest was also collecting the archived pre-change copy under `astraupskill/original/` |
| What hazard did that collection bug create? | The archived test runs `db:push` and `db:seed` against `DATABASE_URL`, which is `file:./dev.db`, the developer database |
| What two excludes fixed it? | `"**/astraupskill/**"` in `vitest.config.ts` and `"astraupskill/original"` in `tsconfig.json` |
| How long does a full `npm test` take, and why? | 229 seconds on the last recorded run; every case copies a seeded SQLite baseline file back into place |
| Which undocumented difference exists between `refundOrder`'s two return paths? | The replay branch returns an order including refunds and payments; the normal path assembles its result separately, and no test asserts they match |
