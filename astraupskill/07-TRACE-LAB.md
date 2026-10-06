# Trace lab

Follow one GraphQL `refundOrder` mutation from the HTTP request to the last
row it writes. Open each cited line as you go; the goal is to be able to
redraw this from memory.

## The path

| # | Boundary | Where | What happens |
|---|---|---|---|
| 1 | HTTP entry | `src/app/api/graphql/route.ts:64-73` | `POST` handler; `guardQuerySize` (lines 27-51) returns 413 for bodies over 25,000 chars. |
| 2 | Identity | `route.ts:17-24` -> `src/lib/auth.ts:158` | `authenticateRequest` tries `x-app-token`, then `Authorization: Bearer`, then the session cookie. Failure is `null`, not an error. |
| 3 | Resolver | `src/graphql/schema.ts:593-594` | Passes args and `context.actor` straight to `refundOrder`. No permission check here. |
| 4 | Pre-transaction guards | `src/lib/commerce/orders.ts:529-534` | Safe positive integer amount; non-blank key. Fails -> `INVALID_REFUND` 400, no transaction. |
| 5 | Transaction opens | `orders.ts:536` | Everything below uses `tx`. |
| 6 | Load + authorize | `orders.ts:537-549` | Order with `payments` and `refunds`; `NOT_FOUND` 404; then `assertPermission(actor, "manage_orders", order.channelId)` -> `FORBIDDEN` 403. |
| 7 | Payment | `orders.ts:551-554` | `order.payments[0]`; none -> `INVALID_REFUND` 409. |
| 8 | Replay | `orders.ts:556-568` | Key found: identity mismatch -> `IDEMPOTENCY_CONFLICT` 409; match -> return the order, **no writes**. |
| 9 | Balance | `orders.ts:570-572` | `amountCaptured <= 0` or `amount > amountCaptured` -> `INVALID_REFUND` 400. |
| 10 | Writes | `orders.ts:574-649` | See the table below. |
| 11 | Response | `orders.ts:651-657` | Order with `refunds` and `payments`. |
| 12 | Errors out | `route.ts:15` | `maskedErrors: false`, so an `AppError`'s message reaches the client in the GraphQL `errors` array. Nothing in `route.ts` maps `AppError.status` to the HTTP status. |

Note where step 6 sits: authorization happens **inside** the transaction,
after a read, because the permission is channel-scoped and the channel comes
from the order row.

## What step 10 writes

| Order | Write | Line |
|---|---|---|
| a | `PaymentTransaction` (kind `REFUND`, the key) via `createPaymentTransaction` | `orders.ts:574-584`, `webhooks.ts:84-94` |
| b | `Refund` row, status `SUCCEEDED` | `orders.ts:596-604` |
| c | `Payment.amountCaptured -= amount`, `Payment.status` | `orders.ts:606-615` |
| d | `Order.paymentStatus` (not `Order.status`) | `orders.ts:617-622` |
| e | `AuditLog` `order.refunded` | `orders.ts:624-637` |
| f | One `WebhookDelivery` per active `PAYMENT_UPDATED` webhook of each active app whose `channelScope` is empty or includes the order's channel | `orders.ts:639-649`, `webhooks.ts:11-54` |

All six commit together or not at all.

## Trace it yourself

For each scenario fill in: step where it stops, response (or error code and
status), and which of rows a-f were written. Start state for every scenario:
one order, its payment set to `amountCaptured: 100`, an admin actor, and one
active app with a `PAYMENT_UPDATED` webhook and empty `channelScope`.

1. `refundOrder(id, 40, "r", "k1", admin)`
2. then `refundOrder(id, 60, "r", "k2", admin)`
3. then `refundOrder(id, 60, "r", "k2", admin)` again
4. then `refundOrder(id, 40, "r", "k2", admin)`
5. on a fresh order: `refundOrder(id, 40, "r", "k3", null)`
6. on a fresh order: `refundOrder(id, 0, "r", "k4", admin)`

**Check.**

| # | Stops at | Result | Rows written |
|---|---|---|---|
| 1 | 11 | order; balance 60, paymentStatus `PARTIALLY_REFUNDED` | a-f (f: 1 delivery) |
| 2 | 11 | order; balance 0, paymentStatus `REFUNDED` | a-f |
| 3 | 8 | order (replay) | none |
| 4 | 8 | `IDEMPOTENCY_CONFLICT` 409 | none |
| 5 | 6 | `FORBIDDEN` 403 | none (transaction opened and rolled back) |
| 6 | 4 | `INVALID_REFUND` 400 | none (no transaction) |

If your table differs, re-read the lines for the step where you diverged.
Scenario 4 is the one most people get wrong: the balance is 0, so they expect
`INVALID_REFUND`, but step 8 runs before step 9.

## The same trace for `createFulfillment`

| # | Boundary | Where |
|---|---|---|
| 1 | Resolver | `schema.ts:590-591` |
| 2 | Shape guards (no transaction) | `orders.ts:262-275` |
| 3 | Transaction opens | `orders.ts:277` |
| 4 | Load order + authorize | `orders.ts:278-294` |
| 5 | State guard | `orders.ts:296-298` |
| 6 | Ownership, remaining quantity, allocation | `orders.ts:300-321` |
| 7 | Writes: `Fulfillment` + lines, per-reservation stock decrement, `StockMovement`, reservation delete/shrink, `quantityFulfilled` | `orders.ts:323-401` |
| 8 | Status recompute from refreshed lines | `orders.ts:403-416` |
| 9 | Audit + `FULFILLMENT_CREATED` webhook rows | `orders.ts:418-440` |
| 10 | Response | `orders.ts:442-452` |

Step 8 re-reads the lines (`orders.ts:403-409`) rather than computing the new
status from the in-memory order. That is deliberate: the in-memory
`order.lines` still hold the pre-increment `quantityFulfilled`.

## Using the trace to debug

- Response succeeded but `Payment` unchanged -> you hit step 8 (replay), not
  step 10. Check the key.
- `AuditLog` row exists without a matching `Payment` change -> something
  wrote outside `tx`. In this code nothing does; if you see it after an edit,
  look for `prisma.` inside the callback.
- An honest retry fails only after the balance reaches zero -> steps 8 and 9
  are in the wrong order (04, lab 4).
