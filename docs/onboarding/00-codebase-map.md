# Codebase Map

## What Kind of Application This Is

This repository is a modern full-stack web application that acts as a headless commerce backend with a built-in staff dashboard.

Observed from code:
- The API surface is GraphQL-first and lives at `src/app/api/graphql/route.ts` plus `src/graphql/schema.ts`.
- The domain is commerce: channels, products, variants, stock, checkouts, orders, payments, promotions, apps, and webhooks.
- The UI is a Next.js App Router admin dashboard under `src/app/admin`.
- Persistence is handled through Prisma against SQLite.

Inference / likely intent:
- The repo is trying to model a Saleor-style architecture where storefronts talk to a headless API, while staff use an internal admin UI.
- The admin UI is intentionally thin. Most real business rules live in service files under `src/lib/commerce`.

## Major Architectural Layers

### 1. UI Layer

Main locations:
- `src/app`
- `src/components`

Responsibility:
- Render pages for staff users.
- Gather form input.
- Call server actions.
- Show read models fetched from the database.

What is notable here:
- The admin pages are server-rendered and read directly from Prisma.
- Mutating actions are mostly centralized in `src/app/admin/actions.ts`.

### 2. API Boundary Layer

Main locations:
- `src/app/api/graphql/route.ts`
- `src/graphql/schema.ts`

Responsibility:
- Accept HTTP requests.
- Authenticate the caller.
- Apply some request-level safeguards.
- Define GraphQL types, queries, and mutations.
- Translate API calls into service-layer calls.

Why it matters:
- This is where transport concerns and domain concerns meet.
- Reviewers should watch for validation, authorization, and accidental business logic leaking into resolvers.

### 3. Domain Service Layer

Main location:
- `src/lib/commerce`

Responsibility:
- Implement the actual commerce rules.
- Coordinate pricing, stock, order transitions, refunds, webhooks, and app registration.
- Own transactional behavior.

Observed from code:
- `checkout.ts` handles reservations, shipping method resolution, promotions, and dummy payments.
- `orders.ts` handles checkout completion, fulfillment, cancellation, and refunds.
- `catalog.ts` handles channel setup, product/channel publishing, stock adjustments, and app/webhook creation helpers.
- `webhooks.ts` handles event enqueueing, delivery retries, signatures, and payment transaction idempotency records.

### 4. Security / Identity Layer

Main locations:
- `src/lib/auth.ts`
- `src/lib/rbac.ts`
- `src/lib/rate-limit.ts`

Responsibility:
- Login and session creation.
- Request authentication for users and apps.
- Permission checks and channel scoping.
- Very simple in-memory rate limiting.

### 5. Persistence Layer

Main locations:
- `prisma/schema.prisma`
- `src/lib/prisma.ts`
- `prisma/seed.ts`
- `scripts/db-push.ts`

Responsibility:
- Define persistent data structures and relationships.
- Create the Prisma client.
- Seed a runnable demo environment.
- Apply schema SQL to SQLite.

## Major Runtime Boundaries

### Staff UI

- Browser requests pages in `src/app/admin`.
- Forms submit to server actions in `src/app/admin/actions.ts`.
- Server actions call service functions in `src/lib/commerce`.

### GraphQL API

- Requests enter through `src/app/api/graphql/route.ts`.
- Context is built with `authenticateRequest`.
- Resolvers in `src/graphql/schema.ts` enforce permissions and call services.

### Database

- Prisma is the main persistence boundary.
- The schema models most major concepts explicitly instead of hiding them in unstructured JSON.
- Some metadata fields are JSON strings stored in text columns.

### Background / Event-ish Work

- Webhook deliveries are stored in the database first, then processed later by `processPendingWebhookDeliveries`.
- This is not a separate worker process yet; it is a function that can be triggered from the app.

### External Integrations

- App tokens support external callers.
- Webhooks are the main outbound integration mechanism.
- Payments are abstracted only lightly right now; the active implementation is a dummy/manual flow.

## Important Directories

### `src/app`

Observed from code:
- Next.js App Router pages, layouts, and route handlers.
- Contains both staff UI and the GraphQL route.

### `src/app/admin`

Observed from code:
- Main staff-facing surface.
- Layout gate checks dashboard access before rendering children.
- Individual pages query data directly and submit forms to shared actions.

Why it seems organized this way:
- Read paths stay simple.
- Write paths are centralized, which makes the mutation surface easier to audit.

### `src/graphql`

Observed from code:
- Central GraphQL schema definition and resolver map.

Why it matters:
- This is the contract between clients and the domain services.

### `src/lib`

Observed from code:
- Cross-cutting helpers such as auth, RBAC, Prisma, formatting, JSON helpers, and domain services.

### `src/lib/commerce`

Observed from code:
- The most important domain logic in the repo.

Inference / likely intent:
- This directory is the business core. If a junior developer learns this directory well, they will understand most of the system behavior.

### `prisma`

Observed from code:
- Data model and demo seed data.

### `scripts`

Observed from code:
- One custom schema-application script for SQLite.

Inference / likely intent:
- This script exists because the team wanted a predictable local bootstrap path even when Prisma CLI behavior was awkward.

## How Data Flows Through the App

### Example 1: Staff creates a product

1. A user opens `/admin/products`.
2. The page reads product types, channels, categories, and current products from Prisma.
3. The form posts to `saveProductAction` in `src/app/admin/actions.ts`.
4. That action calls `upsertProduct` in `src/lib/commerce/catalog.ts`.
5. If a channel was selected, the action then calls `publishVariantInChannel`.
6. The page cache is revalidated.

Key lesson:
- UI pages are mostly composition and display.
- The shared action layer coordinates the write flow.
- The catalog service owns the persistence details.

### Example 2: Storefront client completes checkout over GraphQL

1. Client hits `/api/graphql`.
2. `route.ts` checks request size and builds auth context.
3. GraphQL mutation resolver in `src/graphql/schema.ts` applies rate limits and calls `completeCheckout`.
4. `completeCheckout` in `orders.ts` re-runs checkout calculations, validates payment readiness, creates an order, converts reservations into allocations, records payment capture, updates voucher usage, writes an audit log, and queues webhook deliveries.
5. The resolver returns the resulting order.

Key lesson:
- Critical state transitions are concentrated in domain services and wrapped in transactions.

### Example 3: Order fulfillment

1. Staff opens `/admin/orders`.
2. The page shows order lines and warehouses.
3. A form submits to `fulfillOrderAction`.
4. That action calls `createFulfillment` in `orders.ts`.
5. The service validates permissions, checks allocated stock in the chosen warehouse, decrements quantity, updates fulfillment counts, changes order status, logs the event, and queues webhook delivery.

Key lesson:
- Inventory, fulfillment, and order status must stay consistent together.

## Key Concepts and Invariants

### Channel-specific listings are first-class

Observed from code:
- Publication and pricing are not stored directly on `Product` or `ProductVariant`.
- They live in `ProductChannelListing` and `VariantChannelListing`.

Why that matters:
- A product can exist globally but only be purchasable in some channels.
- Price must be resolved in the context of a channel and currency.

### Checkout and order are separate aggregates

Observed from code:
- A checkout can exist, change, expire, and later become an order.
- Orders snapshot addresses and pricing into order records.

Why that matters:
- Mutable pre-purchase state is separated from post-purchase history.

### Inventory is warehouse-scoped and moves through states

Observed from code:
- `Stock` tracks `quantity`, `allocated`, and `reserved`.
- Reservations are created during checkout and converted during order creation.

Why that matters:
- Bugs here can create oversells, phantom stock, or fulfillment failures.

### Server recalculates prices

Observed from code:
- Checkout totals are recalculated in service code.
- The client never submits authoritative totals.

Why that matters:
- This is a core security invariant for commerce systems.

### Payment transaction idempotency is explicit

Observed from code:
- `PaymentTransaction` has unique `idempotencyKey`.
- Service logic reuses existing records if the same key is seen again.

Why that matters:
- This reduces duplicate side effects during retries.

## Where a Junior Dev Should Be Careful

- Do not add business rules only in UI pages or GraphQL resolvers if the same rule should apply everywhere.
- Be very careful editing checkout, stock, and fulfillment code without tracing all quantity fields.
- Watch for stringified JSON fields such as `channelAccess`, `scopes`, `rules`, and metadata fields. They are easy to misuse.
- Server actions currently call some service functions without passing an actor. That is a place to think critically about security expectations.
- The rate limiter is process-local memory. It is fine for demo/local use, but not something to assume is globally reliable.

## Big Picture Risks / Complexity Hotspots

- Checkout pricing and inventory reservation logic in `src/lib/commerce/checkout.ts`
- Order state transitions and allocation consumption in `src/lib/commerce/orders.ts`
- Permission and channel scoping consistency between admin actions, GraphQL resolvers, and services
- Event delivery and retry behavior in `src/lib/commerce/webhooks.ts`
- The very large Prisma schema, because model shape strongly influences every other layer

## Suggested Starting Mental Model

If you only remember one thing at first, remember this:

- `schema.prisma` defines what the business can represent.
- `src/lib/commerce` defines how the business behaves.
- `src/graphql/schema.ts` and `src/app/admin/actions.ts` are the two main ways users reach that behavior.
