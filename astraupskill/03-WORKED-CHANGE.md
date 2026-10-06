# Worked change

Everything below comes from `diff astraupskill/original/src/lib/commerce/orders.ts src/lib/commerce/orders.ts`
(and the same for `webhooks.ts`). Run that diff yourself first; it is about 40
changed lines and this chapter explains each hunk.

## Hunk 1: fulfillment shape guards move in front of the transaction

**Before**, the only quantity check lived inside the transaction, per line:

```ts
// original/src/lib/commerce/orders.ts:289-292
const remaining = orderLine.quantity - orderLine.quantityFulfilled;
if (lineInput.quantity <= 0 || lineInput.quantity > remaining) {
  throw new AppError("Invalid fulfillment quantity.", "INVALID_INPUT", 400);
}
```

Three inputs slipped through that guard:

- `quantity: NaN` - both `NaN <= 0` and `NaN > remaining` are `false`.
- `quantity: 1.5` - a fraction headed for an `Int` column.
- The same `orderLineId` twice. Each occurrence was checked against the same
  *original* `remaining` and the same reservation list, so two lines of 1 on an
  order line of 2 both passed - and the write loop then consumed one
  reservation twice using stale in-memory quantities.

**After** (`orders.ts:262-275`), before any database work:

```ts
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
```

`Number.isSafeInteger` rejects `NaN`, `Infinity`, fractions and anything above
2^53 - 1 in one call. The in-transaction check shrank to
`if (lineInput.quantity > remaining)` (`orders.ts:309`) because the sign is now
guaranteed.

Note what the guard compares: `seenLineIds.has(line.orderLineId)` uses the raw
string, while blankness uses `.trim()`. `"line-1"` and `" line-1"` are two
distinct ids to this guard; the second simply fails the in-transaction lookup
with `NOT_FOUND`. That is acceptable - nothing is written - but know why.

## Hunk 2: fulfillment refuses finished orders

```ts
// orders.ts:296-298 (new)
if (order.status !== OrderStatus.UNFULFILLED && order.status !== OrderStatus.PARTIALLY_FULFILLED) {
  throw new AppError("Order cannot be fulfilled in its current state.", "INVALID_INPUT", 409);
}
```

Before this, `order.status` was never read. An order marked `CANCELED`
without releasing its reservations - exactly what the test does at
`commerce.test.ts:304` - could still be fulfilled. Through `cancelOrder` the
reservations are deleted, so the old code failed with `INSUFFICIENT_STOCK`:
the right outcome for the wrong reason. This guard
needs the order row, so it is correctly **inside** the transaction, after
`assertPermission` (`orders.ts:294`).

What was *not* added: the warehouse allocation check
(`"Not enough allocated stock in the selected warehouse."`, `orders.ts:318-320`)
and the line-ownership lookup (`orders.ts:303-306`) were already in the
original. The change put tests on them; it did not invent them.

## Hunk 3: refund input checked before the transaction

```ts
// orders.ts:529-534 (new)
if (!Number.isSafeInteger(amount) || amount <= 0) {
  throw new AppError("Refund amount is invalid.", "INVALID_REFUND", 400);
}
if (typeof idempotencyKey !== "string" || idempotencyKey.trim().length === 0) {
  throw new AppError("Refund idempotency key is required.", "INVALID_REFUND", 400);
}
```

## Hunk 4: the refund balance rule

**Before:**

```ts
// original/src/lib/commerce/orders.ts:525-533
const payment = order.payments[0];
if (!payment || payment.amountCaptured <= 0) {
  throw new AppError("Order does not have a captured payment to refund.", "INVALID_REFUND", 409);
}

const refundedAmount = order.refunds.reduce((sum, refund) => (refund.status === RefundStatus.SUCCEEDED ? sum + refund.amount : sum), 0);
if (amount <= 0 || refundedAmount + amount > payment.amountCaptured) {
  throw new AppError("Refund amount is invalid.", "INVALID_REFUND", 400);
}
```

Walk the ledger. Captured 100. Refund 40: `0 + 40 > 100` is false, allowed;
`amountCaptured` becomes 60. Refund 60: `40 + 60 > 60` is **true**, rejected -
even though 60 is exactly what is left. The first refund always passes, which
is why a single-refund test never caught this.

**After** (`orders.ts:551-572`), the depleted-balance test moved below the
replay lookup and the history sum is gone:

```ts
const payment = order.payments[0];
if (!payment) {
  throw new AppError("Order does not have a captured payment to refund.", "INVALID_REFUND", 409);
}

const existingTransaction = await tx.paymentTransaction.findUnique({ where: { idempotencyKey } });
if (existingTransaction) {
  if (existingTransaction.paymentId !== payment.id || existingTransaction.kind !== PaymentTransactionKind.REFUND || existingTransaction.amount !== amount) {
    throw new AppError("Idempotency key is bound to a different payment transaction.", "IDEMPOTENCY_CONFLICT", 409);
  }
  return tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { refunds: true, payments: true } });
}

if (payment.amountCaptured <= 0 || amount > payment.amountCaptured) {
  throw new AppError("Refund amount is invalid.", "INVALID_REFUND", 400);
}
```

(The real file spreads the `include` over several lines; it is condensed here.)

## Hunk 5: identity binding in `createPaymentTransaction`

**Before** (`original/src/lib/commerce/webhooks.ts:74-79`), any key match was
a replay:

```ts
if (existing) {
  return {
    transaction: existing,
    created: false,
  };
}
```

So `createDummyPayment(checkoutB, "bound-key")` after
`createDummyPayment(checkoutA, "bound-key")` returned checkout A's
authorization as if B had been authorized - a synthetic success. **After**
(`webhooks.ts:74-82`) the same three-field comparison as in `refundOrder` runs
first and throws `IDEMPOTENCY_CONFLICT` (409). The test
`"binds payment idempotency keys to payment and amount"` (`commerce.test.ts:354-359`) pins it.

## Why the replay check must come before the balance check

Before the change, retrying the refund that emptied the payment hit
`payment.amountCaptured <= 0` and returned **409 "does not have a captured
payment"** - a caller who had succeeded was told they failed. After the change
the retry finds its own transaction first and returns the order. The
ordering is the whole fix; Exercise 9 in 05 asks you to swap it back and
watch.

## Three variations to reason through

Predict first, then confirm with the harness or tests in 04/05. All of them
need an actor with `manage_orders` (the tests use `getAdminActor()`), or the
in-transaction cases fail with `FORBIDDEN` before reaching the guard you meant
to test.

1. `createFulfillment(order.id, warehouse.id, [{orderLineId: id, quantity: 1}, {orderLineId: id, quantity: 1}], actor)`
   -> `INVALID_INPUT` 400 from Phase 1. No transaction opened.
2. Captured set to 100, refund 40 (`k1`), then refund 61 (`k2`) -> `INVALID_REFUND` 400,
   because 61 > the current balance 60.
3. Refund 60 with `k2` after `k1`=40, then `k2` with 40 -> `IDEMPOTENCY_CONFLICT` 409;
   then `k2` with 60 again -> the order is returned, and `Refund` /
   `PaymentTransaction` row counts are unchanged.
