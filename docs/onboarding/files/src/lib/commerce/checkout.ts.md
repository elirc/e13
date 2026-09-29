# `src/lib/commerce/checkout.ts`

## What This File Is For

This file implements checkout behavior before an order exists. It is a core domain service and one of the main complexity hotspots in the codebase.

## Why This File Matters

It teaches several critical backend skills:
- recalculating server-owned totals
- inventory reservation logic
- transaction boundaries
- channel-aware purchasability
- shipping and promotion resolution

If a junior developer understands this file well, they will understand much of the application's real business logic.

## Key Exports / Main Units

- `resolveShippingMethods`
- `recalculateCheckout`
- `createCheckout`
- `setCheckoutEmail`
- `setCheckoutLine`
- `setCheckoutAddresses`
- `selectCheckoutShippingMethod`
- `applyVoucher`
- `createDummyPayment`
- `getCheckoutByToken`
- `getAvailableShippingMethods`

Important internal units:
- `getCheckoutForPricing`
- `resolveShippingMethodsInternal`
- `syncCheckoutReservations`
- `recalculateCheckoutInternal`

## How It Works

The heart of the file is `recalculateCheckoutInternal`.

That function:
1. loads the checkout with rich related data
2. filters listings down to the checkout's channel
3. validates that variants are published and purchasable
4. resolves catalog promotions and order promotions
5. validates and applies a voucher
6. resolves shipping availability and amount
7. recalculates line totals, subtotal, discount, tax, and total
8. synchronizes stock reservations to the new quantities

`syncCheckoutReservations` is especially important:
- it compares desired quantity with already reserved quantity
- it increments `reserved` on stock rows
- it creates or updates reservation rows
- it releases stale or excess reservations

This means checkout is not just a basket. It actively changes inventory state.

## How It Connects To Other Files

Inbound:
- GraphQL checkout mutations call these functions.
- Tests exercise these flows directly.
- Order completion in `orders.ts` depends on recalculation being correct.

Outbound:
- Uses helpers from `helpers.ts` for discounting and rule matching.
- Uses webhook helpers for payment update events.
- Uses Prisma transactions heavily.

## Important Design Choices

- Totals are recalculated server-side every time important checkout state changes.
- Shipping method validity is rechecked after recalculation.
- Reservations are updated inside transactional flows rather than being a separate async job.
- The dummy payment flow records authorization through `PaymentTransaction` idempotency support.

Tradeoffs:
- This is safer and more trustworthy than trusting client totals, but it makes the file dense.
- Reservation logic is explicit and readable, but concurrency concerns become very important.

## Things A Junior Dev Should Notice

- `recalculateCheckoutInternal` is a "must understand" function.
- Channel filtering happens in memory after fetching related listings. That is a deliberate simplification, but it also means you should think about scale.
- Shipping, discounts, taxes, and stock reservations are all coupled by recalculation.
- `setCheckoutLine` looks simple from the outside, but it triggers a much richer recalculation path.

## Code Review Lens

Focus on:
- whether totals are still derived from authoritative data
- whether inventory state remains consistent after each branch
- whether new discount or shipping logic composes correctly with the existing calculation order
- whether all mutation paths still end in recalculation when needed

Subtle bugs:
- applying a voucher before an order-level promotion when the intended precedence is the opposite
- changing line quantities without releasing stale reservations
- allowing a shipping method to remain selected after it is no longer valid
- producing a correct total but incorrect component fields like `discountAmount` or `taxAmount`

## Common Change Scenarios

- Add another promotion rule.
  Also inspect `helpers.ts`, GraphQL inputs, and tests.

- Add a real tax provider.
  Also inspect where tax is currently derived and what should remain server-owned.

- Change stock reservation strategy.
  Also inspect order completion and fulfillment, because they depend on reservation semantics.

- Add click-and-collect or non-shipping flows.
  Also inspect shipping method resolution and order validation.

## Suggested Exercises

- Trace one `setCheckoutLine` call all the way to stock reservation changes.
- Write down the exact order in which subtotal, discounts, shipping, tax, and total are calculated.
- Identify one point where stale data could be dangerous and explain how this file mitigates it.
- Propose one additional test case around vouchers or shipping invalidation.

## Observed Facts vs Inference

Observed from code:
- This file owns checkout recalculation, reservations, shipping resolution, voucher application, and dummy payment authorization.
- Most writes run inside Prisma transactions.

Inference / likely intent:
- The team treats checkout as the main place where inventory and pricing correctness must be defended before an order is allowed to exist.
