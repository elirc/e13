# Interview questions: e13 commerce service

Every technical answer below points at a line you can open. Questions are marked **J** (junior) or **M** (mid).

## Screening

### Q1 (J). Describe the data model in one minute.

Orders are the spine. `prisma/schema.prisma` defines `Order` with `lines`, `payments`, `refunds`, `fulfillments` and `stockReservations`. Stock lives per warehouse per variant in `Stock`, and a `StockReservation` points at a `Stock` row plus the order that holds it. Payments carry `amountCaptured` in integer minor units, and every money movement against a payment is recorded as a `PaymentTransaction` whose `idempotencyKey String @unique` is the deduplication anchor (`prisma/schema.prisma:643`). Refunds are their own rows so the ledger keeps history even though `amountCaptured` shrinks.

### Q2 (J). What is the request path for a fulfillment?

HTTP POST to `/api/graphql`, served by graphql-yoga in `src/app/api/graphql/route.ts:8`. The context builder calls `authenticateRequest(request)` and puts the resulting actor on the context (`src/app/api/graphql/route.ts:17-24`). The mutation `createFulfillment(orderId: ID!, warehouseId: ID!, lines: [FulfillmentLineInput!]!): Order!` is declared at `src/graphql/schema.ts:407` and its resolver simply forwards the args plus `context.actor` into the domain function (`src/graphql/schema.ts:590-591`). All of the real rules live in `src/lib/commerce/orders.ts`.

### Q3 (J). Which layer validates, and why there?

`createFulfillment` validates. `src/lib/commerce/orders.ts:262-275` runs before `prisma.$transaction` is ever called: array non-empty, each `orderLineId` a non-blank string, no duplicate ids, quantity a positive safe integer. The GraphQL layer only gives you type shape (`[FulfillmentLineInput!]!` guarantees an array of objects, not that the array is non-empty or that ids are unique). Putting the rule in the domain function means the test suite, which imports the function directly, exercises the same guard the HTTP caller hits.

### Q4 (J). How does authorization work?

`assertPermission(actor, "manage_orders", order.channelId)` is called inside the transaction after the order is loaded, at the point where the channel is known. `src/lib/rbac.ts:54-75` resolves permissions from `actor.scopes` for app actors and from a static `rolePermissions` map for users, then applies a channel check: `INSTANCE_ADMIN` bypasses it, otherwise an actor with an empty `channelAccess` list is treated as all-channels and any other actor must list the channel. Failure throws `AppError(..., "FORBIDDEN", 403)` (`src/lib/rbac.ts:77-81`).

### Q5 (J). How are errors shaped?

One class: `AppError(message, code, status)` in `src/lib/errors.ts:1-10`. Codes in this service are `INVALID_INPUT`, `NOT_FOUND`, `INSUFFICIENT_STOCK`, `INVALID_REFUND`, `IDEMPOTENCY_CONFLICT`, `FORBIDDEN`, `UNAUTHORIZED`. The status is carried on the error, not inferred at the edge, so the same throw means 409 whether it is reached from a test or from GraphQL.

### Q6 (M). Where is money represented, and how?

Integer minor units everywhere. `payment.amountCaptured` is an integer; refund amounts are validated with `Number.isSafeInteger(amount) && amount > 0` (`src/lib/commerce/orders.ts:529-531`). There is no float arithmetic on money in the refund path; the only division-shaped code is discount apportionment in `src/lib/commerce/helpers.ts:45-51`, which uses `Math.round` and clamps with `Math.min(amount, ...)` so a percentage discount can never exceed the base.

### Q7 (M). What runs outside the transaction and what runs inside?

Outside: anything that needs no database read. Inside `prisma.$transaction(async (tx) => ...)` (opened at `src/lib/commerce/orders.ts:277`): the order load, the permission check, the state check, the per-line existence, remaining-quantity and allocation checks, then every write. The rule is that a decision that reads rows must read them on the same `tx` client that will write, so the decision and the write see one snapshot. Moving the state check out would open a time-of-check-to-time-of-use window in which the order is canceled between the check and the stock decrement.

## Deep dive

### Q8 (M). Walk me through the bug you fixed in fulfillment.

Before the change, `createFulfillment` took the `lines` array and went straight into the transaction. Each line was checked on its own: `remaining = orderLine.quantity - orderLine.quantityFulfilled`, reject if `lineInput.quantity > remaining` (`src/lib/commerce/orders.ts:308-311`). Send the same `orderLineId` twice with quantity 1 against a line with 1 remaining and both entries pass, because neither sees the other. The write loop then runs twice: two `stock.update` decrements, two `stockMovement` rows, and `quantityFulfilled` incremented twice (`src/lib/commerce/orders.ts:340-399`). Stock is consumed twice for one unit sold. The fix is a `Set<string>` accumulated before the transaction opens, rejecting a repeated id with `INVALID_INPUT`/400 (`src/lib/commerce/orders.ts:266-275`).

### Q9 (M). Why reject duplicates instead of summing them?

Summing is defensible product behavior, but it changes the contract silently: a client that accidentally sends the same line twice would get a successful 200 and a double shipment. Rejecting makes the client's mistake visible at the boundary, and it is the cheaper guard because it needs no database read, so it can live outside the transaction where it costs nothing. The test asserts the stronger property: the rejection must leave the whole order graph byte-identical (`src/lib/commerce/commerce.test.ts:277-297` snapshots the order with lines, reservations and fulfillments before and after and asserts `toEqual`).

### Q10 (M). The refund balance bug. What was wrong and what is the invariant?

The old guard added prior refunds to the requested amount and compared the total against `payment.amountCaptured`. That double-counts, because this code path already decrements `amountCaptured` on every successful refund: `newCapturedAmount = payment.amountCaptured - amount` and the payment is updated with it (`src/lib/commerce/orders.ts:606-615`). So after refunding 40 of 100, captured is 60 and the historical 40 is already reflected. Adding it back rejected the legitimate second refund. The invariant is one sentence: **`payment.amountCaptured` is the remaining refundable balance**. The guard is therefore `if (payment.amountCaptured <= 0 || amount > payment.amountCaptured)` (`src/lib/commerce/orders.ts:570-572`). The test walks 100 to 60 to 0 and asserts the terminal status is `REFUNDED` (`src/lib/commerce/commerce.test.ts:314-328`).

### Q11 (M). Explain the idempotency fix.

The key was looked up but not bound. Now `refundOrder` loads `paymentTransaction.findUnique({ where: { idempotencyKey } })` and, if a row exists, compares three fields: `paymentId`, `kind === REFUND`, and `amount`. Any mismatch is `IDEMPOTENCY_CONFLICT`/409; a full match returns the stored order and writes nothing (`src/lib/commerce/orders.ts:556-568`). Identity is the triple, not the key alone. The same triple is enforced one layer down in `createPaymentTransaction` (`src/lib/commerce/webhooks.ts:74-82`), so a caller that reaches the helper by another route gets the same answer.

### Q12 (M). Why is the replay check placed before the balance check?

Order matters. A replay of "refund 40" arriving after the balance has already dropped to 60 must still be a replay, not a fresh request. If the balance guard ran first it would be evaluated against a balance that already includes the effect of the original call, which is fine for 40 of 60 but is wrong in the exhaustive case: replaying "refund 100 of 100" after the balance reached 0 would hit `payment.amountCaptured <= 0` and return `INVALID_REFUND` instead of the stored receipt. The early return at `src/lib/commerce/orders.ts:561-567` makes replay a decision, not an accident of arithmetic.

### Q13 (M). What breaks if I delete line 268?

Line 268 is the combined shape-and-uniqueness guard. Delete it and three things stop being checked: a `null` entry in the array (it would throw a `TypeError` on property access instead of a 400), a non-string or blank `orderLineId`, and duplicates. The duplicate case is the dangerous one, because it does not crash; it succeeds and over-consumes stock. `src/lib/commerce/commerce.test.ts:277` is the test that goes red.

### Q14 (M). What breaks if I move the state check at line 296 outside the transaction?

Nothing fails. Every test still passes, because the suite is single-process and nothing mutates the order between the check and the writes. That is the honest answer, and it is the interesting one: the defect is a race you cannot reach with the current tests, so the follow-up is "what test would catch it", and the answer is that you would need a second connection to cancel the order between the two points, which SQLite in this configuration will not let you demonstrate cleanly.

### Q15 (M). Is the idempotency handling concurrency-safe?

No, and I would say so in the interview. `createPaymentTransaction` does `findUnique` then `create` (`src/lib/commerce/webhooks.ts:68-94`). Two processes presenting the same brand-new key can both see no row and both attempt the insert. The database saves you, because `idempotencyKey String @unique` (`prisma/schema.prisma:643`) turns the second insert into a constraint violation, but the code does not catch it, so the loser gets a raw Prisma `P2002` rather than a replay. The production pattern is to attempt the insert and catch `P2002`, then re-read; the wrinkle is that a constraint violation aborts the enclosing transaction, so the recovery read needs a fresh connection. The shipped code is correctly labelled single-process safe.

### Q16 (M). Why does `createFulfillment` re-read the order after writing?

To decide the terminal status from persisted state rather than from in-memory arithmetic. `refreshedOrder` is fetched inside the same transaction and `fullyFulfilled` is `lines.every(line => line.quantityFulfilled >= line.quantity)` (`src/lib/commerce/orders.ts:403-409`). Recomputing from the rows you just wrote means the status cannot drift from the line counters, which is the property an order-status bug usually violates.

### Q17 (M). How does stock actually get consumed?

Per line, the code filters the order's reservations down to those whose `stock.warehouseId` matches the requested warehouse and whose `stock.variantId` matches the line's variant, then drains them greedily: `consume = Math.min(reservation.quantity, remaining)`, decrement both `allocated` and `quantity` on the stock row, write a `StockMovement` of type `FULFILL` with `quantityDelta: -consume`, then either delete the reservation if it was fully consumed or reduce it (`src/lib/commerce/orders.ts:342-390`). Reservations are the allocation ledger; movements are the audit trail.

### Q18 (M). There is a known inconsistency in `refundOrder`'s return shape. What is it?

The replay branch returns `tx.order.findUniqueOrThrow({ include: { refunds: true, payments: true } })` (`src/lib/commerce/orders.ts:561-567`), while the normal path assembles its result further down the function. No test asserts the two shapes match. A consumer that reads a field present only on the normal path would see it disappear on a replay. It is documented in `astraupskill/VERIFICATION.md` under "Known shape difference" rather than papered over.

## Behavioral

### Q19 (J). Tell me about a bug you found that tests were not catching.

**S**: A commerce service with orders, fulfillment and refunds on Next.js 16 and Prisma 7. **T**: Audit the order commands for correctness before the service took real traffic. **A**: I read the fulfillment path end to end and noticed each line was validated in isolation inside a loop, with no cross-line check. I wrote the failing test first: two entries naming the same order line, asserting the order graph is unchanged afterwards. It failed by succeeding, which is the worst way for a test to fail. Then I added a `Set` of seen ids before the transaction opens. **R**: `src/lib/commerce/commerce.test.ts:277-297` now pins it, and the full suite is 11 tests in one file, green.

### Q20 (M). Tell me about a time you disagreed with existing code.

**S**: The refund guard summed historical refunds into the requested amount. **T**: A second legitimate refund was being rejected and I had to decide whether to relax the guard or change the model. **A**: I traced what `amountCaptured` actually means by following the write: the same function decrements it on every refund. So the historical refunds were already accounted for and the guard was counting them twice. Rather than patch the arithmetic I wrote down the invariant, "captured is the remaining refundable balance", and made the guard a single comparison against it. **R**: A 100-unit payment now refunds 40 then 60, ending at balance 0 and status `REFUNDED`, asserted at `src/lib/commerce/commerce.test.ts:322-327`.

### Q21 (M). Tell me about a time your change was about the test infrastructure, not the feature.

**S**: The repository shipped a pre-change copy of the code under `astraupskill/original/` for diffing. **T**: Report the true test count. **A**: The reported 17 tests was 11 real ones plus 6 from the archived copy, which Vitest's default include was collecting. Worse, the archived test calls `npm run db:push` and `db:seed` against the project's own `DATABASE_URL`, which is `file:./dev.db`, so a plain `npm test` was capable of reseeding the development database. I added `"**/astraupskill/**"` to the Vitest `exclude` and `"astraupskill/original"` to the TypeScript `exclude`, since `tsc --noEmit` was failing on the same files with two TS2558 errors. **R**: `npm test` reports 11 of 11 and leaves `dev.db` untouched; `npx tsc --noEmit` went from exit 2 to exit 0.

### Q22 (J). How do you know your change is correct?

I prefer tests that assert the absence of side effects, not just the thrown error. The duplicate-line test snapshots the order with its lines, reservations and fulfillments into plain JSON, runs the rejected command, re-snapshots and asserts deep equality. That catches a partial write, which a `rejects.toThrow` assertion would not. The replay test does the same for payments, refunds and transactions (`src/lib/commerce/commerce.test.ts:338-349`).

## Follow-ups an interviewer will ask next

### F1. "You said reject duplicates. What if the client is a UI that legitimately splits a line?"

Then the correct fix is not to loosen the guard but to change the input contract, because a split line is two shipments, which is two fulfillments, not one fulfillment with two identical entries. I would keep the 400 and add a second call.

### F2. "You said the invariant is that captured is the remaining balance. Does that lose information?"

It loses the original captured amount from the payment row, yes. It is recoverable by summing the `Refund` rows for the payment, which are never deleted, so the ledger is intact even though the running total is destructive. If reporting needed the original directly I would add an `amountCapturedOriginal` column rather than reintroduce the summation into the guard.

### F3. "You said that moving the state check out of the transaction breaks nothing. So why not move it?"

Because passing tests are evidence about the tests, not about the system. The check reads a row, and any check that reads a row and then writes based on it must hold the same snapshot. I would not trade a real invariant for a shorter transaction unless a profile showed the transaction was a contention problem, and here the transaction is already short.

### F4. "Your idempotency is single-process safe. What would you do first if we deployed two instances?"

Change `createPaymentTransaction` to insert first and catch `P2002` on the unique index that already exists, and make the recovery read use a connection outside the aborted transaction. That is a contained change in one function, which is the argument for having put the identity check there rather than scattering it.

### F5. "Your suite takes minutes. Is that acceptable?"

It took 229 seconds on the last recorded run because each case copies a seeded SQLite baseline file back into place. It is acceptable for a suite this size in CI and unacceptable for an edit loop, which is why I use `-t "part of the name"` while writing. The structural fix is to replace the file copy with a transaction that rolls back per test, which is a bigger change than it sounds because the code under test opens its own transactions.

### F6. "Which of these three fixes would you ship first if you could only ship one?"

The duplicate-line guard, because it is the only one that silently destroys inventory. The refund balance bug rejects valid work, which is visible and annoying but not corrupting, and the unbound idempotency key requires a caller to reuse a key against a different payment, which is rarer than a double-submitted form.
