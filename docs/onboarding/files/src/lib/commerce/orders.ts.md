# `src/lib/commerce/orders.ts`

## What This File Is For

This file handles post-checkout order workflows: turning a checkout into an order, fulfilling it, canceling it, refunding it, and listing it. It is a core domain service.

## Why This File Matters

This file is important because it handles the highest-consequence state transitions in the system:
- money capture
- inventory allocation consumption
- order status changes
- refunds

It teaches how to think about transactional workflows that must leave the system in a consistent state.

## Key Exports / Main Units

- `completeCheckout`
- `createFulfillment`
- `cancelOrder`
- `refundOrder`
- `listOrders`

Important internal unit:
- `nextOrderNumber`

## How It Works

### `completeCheckout`

This is the biggest flow in the file.

It:
1. loads the checkout and related state
2. short-circuits if the checkout was already completed
3. re-runs checkout recalculation
4. validates required addresses, shipping, and payment readiness
5. creates the order and order lines
6. converts stock reservations into allocations
7. records payment capture idempotently
8. increments voucher usage
9. marks the checkout completed
10. writes an audit log
11. queues order-related webhooks

### `createFulfillment`

This function:
- checks permissions
- validates unfulfilled quantity
- ensures enough allocated stock exists in the chosen warehouse
- creates fulfillment rows
- decrements `allocated` and `quantity`
- updates order line fulfillment counts
- updates order status to partial or full fulfillment

### `cancelOrder`

This releases outstanding allocations and moves the order to `CANCELED`.

### `refundOrder`

This:
- checks permissions
- ensures a captured payment exists
- prevents over-refunding
- records an idempotent refund transaction
- creates a refund record
- updates payment and order payment statuses
- writes audit and webhook side effects

## How It Connects To Other Files

Inbound:
- GraphQL mutations call these flows.
- Admin actions call fulfillment, cancellation, and refund flows.
- Tests use them directly.

Outbound:
- Depends on checkout recalculation from `checkout.ts`.
- Uses permission checks from `rbac.ts`.
- Uses webhook and payment-transaction helpers from `webhooks.ts`.
- Writes audit logs and order-related persistence through Prisma.

## Important Design Choices

- Checkout completion always revalidates server state rather than trusting earlier checkout totals.
- Payment capture and refund paths use idempotency-backed transaction records.
- Reservations are not deleted at order creation; they are reassigned to the order and then consumed later during fulfillment.
- Order status and payment status are separate concepts.

Tradeoffs:
- This makes the workflow safer and more auditable, but it increases the number of moving parts a reviewer must keep in their head.

## Things A Junior Dev Should Notice

- This file assumes the reservation semantics established in `checkout.ts`.
- `completeCheckout` uses snapshots for addresses and shipping method names, not just foreign keys.
- `createFulfillment` is warehouse-specific. It does not treat allocation as a global pool.
- `refundOrder` reasons in terms of captured money, not just total order amount.

## Code Review Lens

Focus on:
- whether all related side effects still move together
- whether idempotency is preserved on retryable money-related operations
- whether partial states are possible if one write succeeds and another fails
- whether order status transitions still match actual line and stock state

Subtle bugs:
- capturing payment but failing to associate it with the created order
- decrementing stock quantity without decrementing allocation
- letting cancellation release allocations from already fulfilled lines
- allowing refund totals to exceed captured payment because prior refunds were counted incorrectly

## Common Change Scenarios

- Add manual order creation.
  Also inspect checkout assumptions and how reservations would or would not apply.

- Add returns after fulfillment.
  Also inspect order line quantity fields, refund behavior, and stock movement semantics.

- Add partial capture support.
  Also inspect `PaymentStatus`, capture logic, and test coverage expectations.

## Suggested Exercises

- Trace one checkout completion and list every table it changes.
- Explain why `completeCheckout` calls back into checkout recalculation instead of using stored totals directly.
- Identify one invariant that must hold after `createFulfillment` returns.
- Propose one missing test around cancellation or refund edge cases.

## Observed Facts vs Inference

Observed from code:
- This file owns order creation, fulfillment, cancellation, refunds, and order listing.
- It relies on transactions and idempotent payment transaction records.

Inference / likely intent:
- The team sees order and money state as the most sensitive part of the product and intentionally keeps those flows concentrated here.
