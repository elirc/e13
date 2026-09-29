# Trace lab

Build a table with columns input, reads, candidate state, writes, and response. For duplicate fulfillment, input parsing reads the line list, uniqueness and quantity guards reject, and the trace stops before a transaction. For a valid partial command, reads establish order state, line allocation, reservation, and warehouse; the transaction writes stock movement, reservation consumption, order status, audit, and webhook intent; the response reflects the committed order. For a refund, key lookup and identity comparison happen first. A first refund then reads the current remaining balance, validates amount, updates payment and creates its transaction and audit/event rows in one transaction. With 100 captured, refund 40 produces 60; refund 60 produces zero; replaying the second key reads its persisted receipt and performs no writes. Reusing the key with a different amount is a conflict even at zero balance. Add a second trace for a foreign warehouse: authorization and allocation fail before writes. Use the trace to locate failures: if the response succeeds but payment rows do not change, the command constructed synthetic success; if audit exists without payment change, side effects escaped the transaction; if replay fails only after balance reaches zero, replay ordering is wrong. The trace is a learner tool grounded in actual function names and table fields, not a toy algorithm.

Trace duplicate fulfillment: input line list → uniqueness and quantity guards → order state and allocation reads → transaction → stock/reservation/order/audit/webhook writes. The rejected path ends before the transaction. Trace refund retry: key lookup → identity comparison → stored receipt return. A first refund instead continues to balance validation → payment update and transaction creation → audit/event commit.

Use a timeline with command input, database reads, candidate state, writes, and returned value. For 100 captured, the first 40 changes remaining balance to 60; the second 60 changes it to zero; a replay of the second key reads the existing transaction and performs no writes. A different amount with that key is a conflict, even when the balance is zero.

## The replay boundary, in the order the trace hits it

Read the refund path in source order: the key is looked up and compared for identity *before* the remaining-balance check, which is why replaying a key that emptied the balance returns its receipt instead of failing. From `src/lib/commerce/orders.ts:556-571`:

```ts
    const existingTransaction = await tx.paymentTransaction.findUnique({ where: { idempotencyKey } });
    if (existingTransaction) {
      if (existingTransaction.paymentId !== payment.id || existingTransaction.kind !== PaymentTransactionKind.REFUND || existingTransaction.amount !== amount) {
        throw new AppError("Idempotency key is bound to a different payment transaction.", "IDEMPOTENCY_CONFLICT", 409);
      }
      return tx.order.findUniqueOrThrow({
        where: { id: orderId },
        include: {
          refunds: true,
          payments: true,
        },
      });
    }

    if (payment.amountCaptured <= 0 || amount > payment.amountCaptured) {
      throw new AppError("Refund amount is invalid.", "INVALID_REFUND", 400);
    }
```

## The six boundaries, with the real expression at each

| # | Boundary | File | Expression |
|---|---|---|---|
| 1 | Public surface | `src/lib/commerce/index.ts` | re-exports `createFulfillment`, `refundOrder` |
| 2 | Request validation | `src/lib/commerce/orders.ts` (Phase 1) | `if (!Number.isSafeInteger(line.quantity) \|\| line.quantity <= 0)` |
| 3 | Transaction opens | `src/lib/commerce/orders.ts:277` | `return prisma.$transaction(async (tx) => {` |
| 4 | Authorization + state | same callback | `assertPermission(actor, "manage_orders", order.channelId)` then the `order.status` guard |
| 5 | Relation + allocation | same callback | `orderLineMap.get(lineInput.orderLineId)` and `allocated < lineInput.quantity` |
| 6 | Writes + response | same callback | `tx.fulfillment.create(...)` then `tx.order.findUniqueOrThrow(...)` |

Trace a refund the same way and note the one ordering that is easy to get
wrong:

~~~ts
// 1. identity first
const existingTransaction = await tx.paymentTransaction.findUnique({ where: { idempotencyKey } });
if (existingTransaction) { /* conflict or stored receipt */ }

// 2. balance second
if (payment.amountCaptured <= 0 || amount > payment.amountCaptured) {
  throw new AppError("Refund amount is invalid.", "INVALID_REFUND", 400);
}
~~~

Swap those two blocks and a perfectly legitimate retry of a full refund starts
failing with "invalid amount", because the balance it is being compared
against is the zero that the *first* attempt produced. Replay before balance.
