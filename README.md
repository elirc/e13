# Northstar Commerce

Headless, multi-channel commerce platform with:

- GraphQL-first API at `/api/graphql`
- staff admin dashboard at `/admin`
- channel-aware catalog, pricing, checkout, orders, inventory, promotions, and webhooks
- Prisma-backed domain model and Vitest coverage for the highest-risk commerce flows

## Stack

- Next.js 16 + React 19
- GraphQL Yoga
- Prisma + SQLite
- Server Actions for the admin workflows
- Vitest for domain/service tests

## Run locally

```bash
npm install
npm run db:generate
npm run db:push
npm run db:seed
npm run dev
```

Open `http://localhost:3000`.

## Seeded access

- Admin dashboard: `http://localhost:3000/login`
- Email: `admin@northstar.test`
- Password: `admin1234`

## Useful commands

```bash
npm run dev
npm run build
npm run lint
npm test
```

## What’s included

- Multi-channel core: channels, warehouses, shipping zones, per-channel product and variant listings
- Catalog: product types, categories, variants, media-ready model, metadata fields, tax classes
- Checkout: guest checkout, address capture, shipping method selection, vouchers, dummy payments
- Orders: safe checkout completion, allocations, fulfillments, cancellations, refunds
- Promotions: order and catalog promotions plus vouchers
- Extensibility: app registration, webhook subscriptions, delivery retries, signature validation
- Dashboard: overview, products, channels, inventory, orders, promotions, and apps screens

## Verification

The local verification suite covers:

- channel-specific publication/pricing
- stock reservation and oversell prevention
- checkout completion
- payment idempotency
- fulfillment state transitions
- webhook retry and signature validation

Run with:

```bash
npm test
```
