# Concepts

Seven ideas, each shown in this repo's code. Every one of them transfers to any
CRUD service that moves money or stock.

## 1. The command boundary: decide before you write

A command has two phases. In `createFulfillment` the dividing line is the
`prisma.$transaction(` call at `orders.ts:277`:

- **Before it (`orders.ts:262-275`)**: checks that need *no database read* -
  non-empty array, string non-blank unique `orderLineId`, `Number.isSafeInteger(quantity) && quantity > 0`.
  A request failing here never opens a transaction, so it cannot have written anything.
- **Inside it (`orders.ts:278-321`)**: checks that *need rows* - order exists,
  `assertPermission`, order status, line belongs to this order, quantity not
  above `quantity - quantityFulfilled`, enough allocated stock in the chosen
  warehouse. Only then do the writes start (`orders.ts:323`).

The rule is not "validate everything before the transaction". It is: *checks
that need no read go first; checks that read rows go inside, on `tx`, so the
decision and the write see the same data.* A check moved outside on a separate
`prisma` read opens a time-of-check/time-of-use window.

`refundOrder` follows the same shape: amount and key are validated at
`orders.ts:529-534`, before `prisma.$transaction` at `orders.ts:536`.

## 2. `tx`, not `prisma`, inside a transaction

Inside the callback every read and write uses the `tx` argument - including
helpers, which take it as a parameter (`createPaymentTransaction(tx, ...)`,
`enqueueWebhookEvent(tx, ...)`, `recalculateCheckoutInternal(tx, ...)`). Only
work done through `tx` rolls back when the callback throws. A stray
`prisma.x.create` inside the callback would commit independently, and a stray
`prisma.x.findUnique` would read outside the transaction's view.

That is also why a thrown `AppError` deep inside is safe: Prisma rolls the
transaction back and rethrows, so a 404 on the second line of a fulfillment
leaves the first line's writes undone. Note the difference you will reason
about in 05: Phase-1 failures *never opened* a transaction; relation failures
*opened and rolled back* one. Both leave rows unchanged; only the first is
guaranteed to have done no I/O at all.

## 3. Money is integers, and remainders go somewhere on purpose

Every money column is `Int` (`subtotalAmount`, `amountCaptured`, ...). The
helpers in `src/lib/commerce/helpers.ts` keep that true:

```ts
// helpers.ts:45-51
export function calculateDiscount(amount: number, rewardType: DiscountValueType, rewardValue: number) {
  if (rewardType === DiscountValueType.PERCENTAGE) {
    return Math.min(amount, Math.round((amount * rewardValue) / 100));
  }

  return Math.min(amount, rewardValue);
}
```

`apportionAmount` (`helpers.ts:53-76`) splits a total across lines with
`Math.floor` and then gives the *last* line `total - allocated`, so parts
always sum exactly to the total: `apportionAmount(100, [1, 1, 1])` is
`[33, 33, 34]`. Exercise 3 in 05 proves both properties against the real file.

## 4. A running balance must be counted once

`Payment.amountCaptured` is decremented on every refund
(`orders.ts:606-615`), so it already *is* the remaining refundable balance.
The pre-change guard added the sum of past refunds to the new amount and
compared that with the already-reduced balance - counting the same money twice.
The fix compares once: `amount > payment.amountCaptured` (`orders.ts:570`).
General rule: if a column is mutated destructively, never also subtract its
history.

## 5. Idempotency is semantic, not syntactic

A key match is only a replay if the stored transaction describes the *same
operation*. Both places compare all three fields:

```ts
// webhooks.ts:74-77 (createPaymentTransaction)
if (existing) {
  if (existing.paymentId !== input.paymentId || existing.kind !== input.kind || existing.amount !== input.amount) {
    throw new AppError("Idempotency key is bound to a different payment transaction.", "IDEMPOTENCY_CONFLICT", 409);
  }
```

`refundOrder` repeats the check at `orders.ts:556-568`, *before* the balance
check at `orders.ts:570`. The ordering matters: after a full refund the
balance is 0, so a balance-first check would reject the honest retry of the
call that emptied it.

Because the key column is globally unique (`schema.prisma:643`), the kind
comparison is not theoretical: `completeCheckout` stores
`` `${idempotencyKey}:capture` `` as a `CAPTURE` (`orders.ts:165-174`), and a
refund that reuses that string gets `IDEMPOTENCY_CONFLICT`.

## 6. Authorization: role, then channel

`hasPermission` (`rbac.ts:54-75`) answers two questions in order:

1. Does the actor's role (or, for an app, its `scopes`) include the permission?
   No actor at all -> `false` (`rbac.ts:55-57`).
2. If a `channelId` was given: `INSTANCE_ADMIN` passes; everyone else passes if
   `channelAccess` is **empty** or contains the channel (`rbac.ts:74`).

Read that last line twice. An empty list means *unrestricted*, not *nothing*.
A `CUSTOMER_SUPPORT` user created with `channelAccess: []` can refund orders
in every channel. Whether that default is right is a product decision; the
point is that it is easy to get backwards when you add a user. Exercise 4 pins
it with a test.

## 7. Side effects as rows: the webhook outbox

Commands never call a webhook URL. `enqueueWebhookEvent` (`webhooks.ts:11-54`)
inserts a signed `WebhookDelivery` row with status `PENDING` using the same
`tx`, so the event commits or rolls back with the order change. A separate
`processPendingWebhookDeliveries` (`webhooks.ts:102-184`) later sends due rows
and records success, or `FAILED` with an exponential `nextRetryAt`
(`2 ** attemptCount` minutes). This is the transactional-outbox pattern; its
remaining gaps (no row claim, no attempt cap) are in 06.
