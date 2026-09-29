# Worked change

Consider a fulfillment input containing `{ orderLineId: "line-1", quantity: 2 }` twice. The old loop could validate both occurrences against one original reservation. The repaired boundary checks that the list is nonempty, quantities are finite positive safe integers, and line identifiers are unique before entering the transaction. It then verifies that the order is fulfillable and each line belongs to the requested order and warehouse. A rejected request therefore leaves stock, reservations, status, audit entries, and webhook intents unchanged. For refunds, seed a captured amount of 100 minor units. The first command refunds 40 and leaves 60. The second command refunds 60 and leaves zero. A retry of the second idempotency key is checked against the existing transaction before the zero balance guard and returns the persisted receipt without another provider call or write. Reusing that key with amount 40, another payment, or another operation kind is rejected because the key is bound to request identity. The implementation keeps exact integer arithmetic, the current domain errors, Prisma transaction client, and injected fake fetch seam. This is a bounded repair rather than a new financial ledger. Reviewers can inspect the actual service function, run the focused test, and compare independent serialized database snapshots to see that the behavior belongs to production code.

Before the repair, repeated `orderLineId` values could pass per-line checks and reach mutation. The repaired command first checks that the input is nonempty, every quantity is a finite positive safe integer, and identifiers are unique. Those checks run **outside** `prisma.$transaction`. The order state guard, the line-ownership check and the warehouse allocation check run **inside** it, because each of them needs a database read. The next section shows exactly where the boundary falls.

For refunds, the command validates a nonblank key and positive safe amount, looks up a matching prior transaction before rejecting a depleted balance, and compares the requested amount with the current remaining balance once. A matching replay returns the stored receipt without new payment, save, audit, or event work. A mismatched payment, kind, or amount is rejected. These changes preserve the existing transaction client and domain errors.

## The guards that run before the transaction

This is the pre-transaction half of the repaired command, from `src/lib/commerce/orders.ts:261-277`. Uniqueness and quantity are decided here, which is why a duplicated `orderLineId` never opens a write transaction.

```ts
export async function createFulfillment(orderId: string, warehouseId: string, lines: FulfillmentLineInput[], actor?: Actor | null) {
  if (!Array.isArray(lines) || lines.length === 0) {
    throw new AppError("At least one fulfillment line is required.", "INVALID_INPUT", 400);
  }

  const seenLineIds = new Set<string>();
  for (const line of lines) {
    if (!line || typeof line.orderLineId !== "string" || line.orderLineId.trim().length === 0 || seenLineIds.has(line.orderLineId)) {
      throw new AppError("Fulfillment lines must contain unique order line IDs.", "INVALID_INPUT", 400);
    }
    if (!Number.isSafeInteger(line.quantity) || line.quantity <= 0) {
      throw new AppError("Fulfillment quantity must be a positive safe integer.", "INVALID_INPUT", 400);
    }
    seenLineIds.add(line.orderLineId);
  }

  return prisma.$transaction(async (tx) => {
```

## Which checks run outside the transaction, and which run inside

This is the part of the chapter to read with `src/lib/commerce/orders.ts` open.
`createFulfillment` has two phases, and the dividing line is literally the
`prisma.$transaction(` call at `orders.ts:277`.

**Phase 1 - outside the transaction.** Everything here is a decision about the
*request*, decidable with no database read:

~~~ts
export async function createFulfillment(orderId: string, warehouseId: string, lines: FulfillmentLineInput[], actor?: Actor | null) {
  if (!Array.isArray(lines) || lines.length === 0) {
    throw new AppError("At least one fulfillment line is required.", "INVALID_INPUT", 400);
  }

  const seenLineIds = new Set<string>();
  for (const line of lines) {
    if (!line || typeof line.orderLineId !== "string" || line.orderLineId.trim().length === 0 || seenLineIds.has(line.orderLineId)) {
      throw new AppError("Fulfillment lines must contain unique order line IDs.", "INVALID_INPUT", 400);
    }
    if (!Number.isSafeInteger(line.quantity) || line.quantity <= 0) {
      throw new AppError("Fulfillment quantity must be a positive safe integer.", "INVALID_INPUT", 400);
    }
    seenLineIds.add(line.orderLineId);
  }
~~~

Shape, non-blank identifiers, uniqueness, and positive safe-integer
quantities. A request failing any of these never opens a transaction, so it
cannot have written anything - that is the guarantee the course means by
"validate before you mutate".

**Phase 2 - inside the transaction.** Everything here needs rows:

~~~ts
  return prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: orderId }, include: { lines: true, stockReservations: { include: { stock: true } } } });
    if (!order) throw new AppError("Order not found.", "NOT_FOUND", 404);

    assertPermission(actor, "manage_orders", order.channelId);

    if (order.status !== OrderStatus.UNFULFILLED && order.status !== OrderStatus.PARTIALLY_FULFILLED) {
      throw new AppError("Order cannot be fulfilled in its current state.", "INVALID_INPUT", 409);
    }

    const orderLineMap = new Map(order.lines.map((line) => [line.id, line]));
    for (const lineInput of lines) {
      const orderLine = orderLineMap.get(lineInput.orderLineId);
      if (!orderLine) throw new AppError("Order line not found.", "NOT_FOUND", 404);
      ...
      if (allocated < lineInput.quantity) {
        throw new AppError("Not enough allocated stock in the selected warehouse.", "INSUFFICIENT_STOCK", 409);
      }
    }
~~~

Order lookup, permission, the state guard, line ownership and the warehouse
allocation check are all **inside** the transaction callback. That is correct,
and the reason is worth stating: each one reads a row, and a read that decides
a write must see the same snapshot the write will use. Doing them outside
would introduce a TOCTOU window - the order could be cancelled between the
check and the write.

So the rule is not "validate everything before the transaction". It is:

> Checks that need no database read go outside. Checks that read rows go
> inside, on the transaction client, so the decision and the write see the
> same data.

## What was already there

The warehouse allocation check (`"Not enough allocated stock in the selected
warehouse."`) is **pre-existing behavior**, retained and now covered by a
test. It is present in `original/src/lib/commerce/orders.ts` unchanged. The
delivery summary's phrase "reject ... wrong order or warehouse allocations"
overstates this: what the change added is the order-state guard and the Phase 1
shape checks. Diff `original/src/lib/commerce/orders.ts` against
`src/lib/commerce/orders.ts` and you can see exactly which lines are new.

## The refund balance rule, before and after

This is the subtlest fix in the project. Before:

~~~ts
// original/src/lib/commerce/orders.ts - the guard double-counted
const refundedAmount = order.refunds.reduce((sum, refund) => sum + refund.amount, 0);
if (refundedAmount + amount > payment.amountCaptured) {
  throw new AppError("Refund amount is invalid.", "INVALID_REFUND", 400);
}
~~~

`payment.amountCaptured` is already decremented on every refund. Adding the
historical refunds on top of an already-reduced balance counts the same money
twice, so a legitimate second partial refund is rejected. After:

~~~ts
if (payment.amountCaptured <= 0 || amount > payment.amountCaptured) {
  throw new AppError("Refund amount is invalid.", "INVALID_REFUND", 400);
}
~~~

One comparison against the current balance. The ledger 100 -> refund 40 ->
60 -> refund 60 -> 0 is what the test
`"uses the remaining captured balance for sequential refunds"` pins.

## Identity binding for idempotency keys

A key alone is not an identity. The key plus what it was used for is:

~~~ts
const existingTransaction = await tx.paymentTransaction.findUnique({ where: { idempotencyKey } });
if (existingTransaction) {
  if (existingTransaction.paymentId !== payment.id
      || existingTransaction.kind !== PaymentTransactionKind.REFUND
      || existingTransaction.amount !== amount) {
    throw new AppError("Idempotency key is bound to a different payment transaction.", "IDEMPOTENCY_CONFLICT", 409);
  }
  return tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { refunds: true, payments: true } });
}
~~~

Note the ordering: the replay lookup happens **before** the depleted-balance
check. That order matters. After a full refund the balance is zero, so a
legitimate retry of the successful call would be rejected as "invalid amount"
if the balance check came first - the retry would look like a failure to a
caller who had actually succeeded.

`src/lib/commerce/webhooks.ts:68-82` applies the same binding inside
`createPaymentTransaction`, so authorization and capture keys get the same
protection.

## Three variations to try

1. Call `createFulfillment` with `[{orderLineId: "line-1", quantity: 1}, {orderLineId: "line-1", quantity: 1}]`.
   Expected: rejects with `INVALID_INPUT` 400 before the transaction; every row identical afterwards.
2. Refund 40, then 61, on a payment captured at 100 after the first refund.
   Expected: the second rejects with `INVALID_REFUND` 400, because 61 > the current balance of 60 - not because of any historical sum.
3. Refund 60 with key `k2`, then call again with key `k2` and amount 40.
   Expected: `IDEMPOTENCY_CONFLICT` 409. Then call again with `k2` and amount 60.
   Expected: the stored receipt, no new transaction row, and no change to any counter.
