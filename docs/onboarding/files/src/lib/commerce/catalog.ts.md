# `src/lib/commerce/catalog.ts`

## What This File Is For

This file implements catalog-adjacent and admin-operational write flows. It is a domain service module.

## Why This File Matters

It is a good "first service file" for a junior developer because it is important but less dense than checkout or order logic.

It teaches:
- service-layer CRUD versus domain-layer CRUD
- channel-aware publication
- stock adjustment patterns
- app and webhook registration as domain concerns

## Key Exports / Main Units

- `upsertChannel`
- `upsertWarehouse`
- `assignWarehouseToChannel`
- `upsertProduct`
- `publishVariantInChannel`
- `adjustStock`
- `createPromotion`
- `createVoucher`
- `createAppRegistration`
- `createWebhookRegistration`
- `getDashboardSnapshot`
- `listProducts`
- `listCustomers`

## How It Works

The file is a collection of focused service functions rather than one large flow.

Main clusters:

### Setup and topology

- channels
- warehouses
- channel-to-warehouse links

### Catalog authoring

- upserting product data
- upserting a primary variant
- publishing a product and variant into a channel

### Operational helpers

- stock adjustment with movement audit creation
- dashboard summary counts

### Extensibility

- app registration with hashed token storage
- webhook record creation

Notable implementation detail:
- `publishVariantInChannel` updates both the product-level listing and the variant-level listing. That is easy to miss but critical to purchasability.

## How It Connects To Other Files

Inbound:
- Called by GraphQL mutations.
- Called by admin server actions.

Outbound:
- Uses Prisma directly.
- Uses token helpers from `src/lib/auth.ts`.
- Depends on `src/lib/commerce/webhooks.ts` for dashboard pending-webhook counts.

## Important Design Choices

- The file groups related admin/catalog operations together instead of splitting everything into one-file-per-entity.
- Some functions are straight persistence helpers, while others also encode business rules, such as stock non-negativity and dual listing publication.

Tradeoff:
- This makes the file pragmatic and easy to use, but it means a reviewer must still distinguish simple data writes from real domain constraints.

## Things A Junior Dev Should Notice

- `upsertProduct` is still opinionated. It assumes a particular product/variant editing pattern.
- `adjustStock` does not just mutate a number; it also writes a `StockMovement`.
- App tokens are returned in plain form only at creation time, but only the hash is stored.

## Code Review Lens

Focus on:
- channel-aware correctness
- whether new stock writes also update audit information
- whether app or webhook changes preserve security expectations
- whether list/query helpers return enough related data for callers without hiding too much complexity

Subtle bugs:
- publishing a variant without publishing its parent product
- adjusting stock below zero
- adding a new operational write without creating an audit trail or related side effect

## Common Change Scenarios

- Add richer product editing.
  Also inspect GraphQL inputs, admin forms, and possibly the schema itself.

- Add warehouse routing metadata.
  Also inspect `schema.prisma` and order fulfillment logic.

- Add app scope validation.
  Also inspect `auth.ts`, `rbac.ts`, and GraphQL/admin input handling.

## Suggested Exercises

- Trace how a product becomes purchasable in a channel.
- Explain why stock adjustment also writes a movement record.
- Propose a safer validation check for `createPromotion` or `createVoucher`.

## Observed Facts vs Inference

Observed from code:
- This file owns many admin-facing write operations and some list helpers.
- It includes both catalog operations and app/webhook registration.

Inference / likely intent:
- The team grouped together "operations-side" service functions that are simpler than checkout/order workflows but still central to staff administration.
