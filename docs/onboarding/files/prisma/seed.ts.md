# `prisma/seed.ts`

## What This File Is For

This file seeds a runnable demo environment. It is a setup script, not part of request-time application logic.

## Why This File Matters

This file is important because it shows the smallest coherent version of the system:
- one admin user
- one channel
- one warehouse
- one product and variant
- one shipping method
- one promotion and voucher

For a junior developer, it is one of the best places to learn what the team considers "minimum viable data."

## Key Exports / Main Units

Important unit:
- `main()`: orchestrates the entire seed process

Important patterns:
- repeated use of `upsert`
- hashing the admin password through `hashPassword`
- creating linked entities in a sensible order

## How It Works

The script builds the seed graph from foundational records outward:

1. Creates or updates the admin user.
2. Creates reusable reference data like tax class, product type, and category.
3. Creates channel and warehouse records, then links them.
4. Creates shipping zone and shipping method.
5. Creates a product, variant, and channel publication data.
6. Seeds stock for the variant in the warehouse.
7. Seeds a customer, promotion, voucher, page, menu, and menu item.

Notable implementation detail:
- `upsert` is used almost everywhere. That makes the script repeatable, which is useful in local development and tests.

## How It Connects To Other Files

Inbound:
- `npm run db:seed` executes this file.
- Tests reset the database and run this script before test cases.

Outbound:
- The login flow depends on the seeded admin account.
- Commerce tests assume the seeded channel, variant, warehouse, and voucher exist.
- Admin pages become useful immediately because this file creates displayable records.

## Important Design Choices

- The script seeds a representative path through the system instead of seeding every table equally.
- It uses real service infrastructure for password hashing, which keeps seeded auth behavior realistic.
- It seeds only one main sellable product, which keeps local exploration simple.

Tradeoff:
- This is very convenient for onboarding, but some tests and mental models may overfit to the seed shape if developers are not careful.

## Things A Junior Dev Should Notice

- The order of creation matters because the schema is relational.
- Seed values like `north-america`, `NS-HOODIE-BLK-M`, and `WELCOME10` appear in tests and UI assumptions.
- The script prints the admin credentials at the end, which is a strong hint that local onboarding depends on this seed path.

## Code Review Lens

If this file were in a PR, focus on:
- whether the new seed data still represents a coherent mini-system
- whether test assumptions are being silently changed
- whether new seeded records are idempotent
- whether secrets or unrealistic shortcuts are being introduced

Subtle risks:
- changing a seeded slug or SKU without updating tests
- seeding data that violates the intended multi-channel or inventory assumptions
- making the script non-repeatable by replacing `upsert` with `create`

## Common Change Scenarios

- Add seed data for a second channel.
  Also inspect tests for hard-coded assumptions and any UI that expects only one channel.

- Add a second variant.
  Also inspect product pages, checkout tests, and stock assumptions.

- Seed an app and webhook.
  Also inspect `src/lib/commerce/webhooks.ts` and any admin page display logic.

## Suggested Exercises

- Trace the seeded hoodie from product creation to channel publication to stock.
- List which seeded records are used by tests versus only used for manual exploration.
- Propose one additional seed record that would improve onboarding without making the dataset noisy.

## Observed Facts vs Inference

Observed from code:
- The script creates one end-to-end runnable commerce setup and uses `upsert` extensively.
- It depends on `hashPassword` from the auth layer.

Inference / likely intent:
- The seed is designed to support both onboarding and test setup, not just local demo screenshots.
