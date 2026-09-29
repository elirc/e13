# `prisma/schema.prisma`

## What This File Is For

This file defines the persistent data model for the entire application. It is a schema/contract file, not an execution entry point.

It describes:
- core business entities
- relationships between them
- enums that encode workflow states
- uniqueness constraints the code depends on

## Why This File Matters

This is one of the most important files in the repo because it sets the vocabulary for the whole system.

It teaches broader concepts such as:
- modeling a commerce domain explicitly instead of hiding behavior in generic tables
- separating global product data from channel-specific sellability and price
- representing workflow state with structured enums and join models

## Key Exports / Main Units

Main units are models and enums rather than code exports.

Important enums:
- `RoleType`: staff, customer, and app identities
- `CheckoutStatus`, `OrderStatus`, `PaymentStatus`: workflow state machines
- `PromotionType`, `DiscountValueType`: pricing rule categories
- `WebhookDeliveryStatus`: event delivery lifecycle

Important models:
- `Channel`, `ProductChannelListing`, `VariantChannelListing`
- `Stock`, `StockReservation`, `StockMovement`
- `Checkout`, `CheckoutLine`
- `Order`, `OrderLine`, `Fulfillment`, `Refund`
- `Payment`, `PaymentTransaction`
- `App`, `Webhook`, `WebhookDelivery`

## How It Works

The schema uses a few recurring patterns:

### Core entity plus scoped listing

Observed from code:
- `Product` stores shared product information.
- `ProductChannelListing` stores publication state per channel.
- `VariantChannelListing` stores channel price, compare-at price, and availability.

Why this matters:
- The code can answer "does this thing exist?" separately from "can I buy it in this channel right now?"

### Inventory split into stock, reservations, and movements

Observed from code:
- `Stock` tracks current quantity plus `allocated` and `reserved`.
- `StockReservation` links quantity to either a checkout or an order.
- `StockMovement` acts like an audit trail.

This model supports a staged flow:
1. stock exists in a warehouse
2. checkout reserves it
3. order allocates it
4. fulfillment consumes it

### Checkout and order are intentionally different

Observed from code:
- `Checkout` is mutable and keeps live totals.
- `Order` snapshots addresses and price-related fields into order records.

Inference / likely intent:
- The team wants order history to remain stable even if catalog or address records change later.

### Some flexible fields use JSON stored as text

Observed from code:
- fields like `metadata`, `privateMetadata`, `channelAccess`, `rules`, `scopes`, and `countries` are stored as `String`

Tradeoff:
- This is fast to build with, but it moves some validation burden into application code.

## How It Connects To Other Files

Inbound relationships:
- Prisma client generation uses this file.
- All service files assume these models and constraints exist.
- Seed data in `prisma/seed.ts` populates a subset of these models.

Outbound influence:
- `src/lib/commerce/checkout.ts` relies heavily on `Checkout`, `Stock`, `Voucher`, and channel listing models.
- `src/lib/commerce/orders.ts` relies on order, fulfillment, payment, and reservation models.
- `src/lib/auth.ts` and `src/lib/rbac.ts` depend on `User`, `App`, and `RoleType`.

## Important Design Choices

- Channel-aware listings are separate tables instead of optional columns on product records.
- Inventory is warehouse-scoped instead of being a single stock number per variant.
- Payment idempotency is backed by a unique `PaymentTransaction.idempotencyKey`.
- Audit and webhook delivery data are persisted instead of being ephemeral logs only.

Tradeoffs:
- This schema is richer and more explicit than a small CRUD app, but it is easier to reason about once you learn the patterns.
- JSON-as-text fields speed up iteration, but they weaken static guarantees compared with normalized relational models.

## Things A Junior Dev Should Notice

- The schema is telling you what the service layer must preserve.
- Unique constraints like `variantId_channelId`, `checkoutId_variantId`, and `idempotencyKey` are not just database details; business logic depends on them.
- `Order` has snapshot fields. That is a clue that history matters more than live relational freshness after purchase.
- `App` and `Webhook` are first-class, which means integrations are part of the architecture, not an afterthought.

## Code Review Lens

If this file were in a PR, focus on:
- whether the new model or field captures a true business concept
- whether uniqueness and foreign keys protect the behavior the services assume
- whether channel-aware logic stays channel-aware
- whether new JSON-text fields are being used because the shape is truly flexible, not because the relational model was hard to think through

Edge cases to probe:
- Can the same real-world thing now be represented twice accidentally?
- Will this schema allow historically incorrect order data after related records change?
- Does a new nullable field create a state the service layer does not yet handle?

## Common Change Scenarios

- Add a new promotion rule dimension.
  Inspect `src/lib/commerce/helpers.ts`, `src/lib/commerce/checkout.ts`, and GraphQL input types.

- Add a real payment gateway.
  Inspect `Payment`, `PaymentTransaction`, `orders.ts`, `checkout.ts`, and webhook handling.

- Add warehouse routing rules.
  Inspect `Stock`, `StockReservation`, `Fulfillment`, and the fulfillment logic in `orders.ts`.

- Add staff permission variants.
  Inspect `User`, `App`, `RoleType`, `src/lib/rbac.ts`, and any UI gating logic.

## Suggested Exercises

- Find three uniqueness constraints that protect business logic and explain what would break without each one.
- Trace how a purchasable variant is represented across the schema.
- Identify one field stored as JSON text and propose what a more normalized version might look like.
- Pick one enum and write down the state transitions you think the service layer supports.

## Observed Facts vs Inference

Observed from code:
- The schema explicitly models channels, listings, stock lifecycle, orders, payments, promotions, apps, and webhooks.
- Several operational states are represented as enums.
- Historical order data is partly snapshotted into text fields.

Inference / likely intent:
- The architecture is designed to keep commerce rules in the backend and make multi-channel behavior impossible to ignore.
- The team values shipping breadth of features quickly, which likely explains the frequent use of JSON-text fields for flexible configuration.
