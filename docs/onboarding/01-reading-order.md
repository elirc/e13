# Reading Order

This reading order is meant to build judgment, not just familiarity. Each stage adds one more layer of responsibility: structure, boundaries, business rules, then verification.

## Stage 1: Start With The System Shape

Read:
- `README.md`
- `prisma/schema.prisma`
- `prisma/seed.ts`

Why this comes first:
- Before reading implementation details, you need to know what the system is trying to represent.
- In this repo, the data model tells a large part of the architectural story.

What to learn:
- Which business objects exist.
- Which objects are global versus channel-specific.
- What a "normal" demo environment looks like.

After this stage, you should understand:
- What the product does at a high level.
- The difference between products, variants, channel listings, stock, checkout, and order.
- Why the app has both staff users and app integrations.

Suggested tracing exercise:
- Pick the seeded hoodie product and trace how it is represented across product, variant, channel listing, and stock records.

## Stage 2: Learn The Runtime Boundaries

Read:
- `src/lib/prisma.ts`
- `src/lib/auth.ts`
- `src/lib/rbac.ts`
- `src/app/api/graphql/route.ts`

Why this comes next:
- These files explain how code gets database access, how callers are identified, and how requests enter the system.
- They are lower in complexity than the commerce services, but they strongly shape everything else.

What to learn:
- How the Prisma client is created and reused.
- How sessions and app tokens become `Actor` objects.
- How permissions are checked.
- What happens before a GraphQL request reaches a resolver.

After this stage, you should understand:
- How a request becomes an authenticated user or app.
- Where rate limiting and request-size protection happen.
- Why channel scoping is a separate concern from role permissions.

Suggested tracing exercise:
- Trace one admin login from form submission to session cookie creation to admin layout gating.

## Stage 3: Read The API Contract

Read:
- `src/graphql/schema.ts`

Why this gets its own stage:
- This file is large, but it is the best map of public behavior.
- It shows what the app exposes without forcing you to understand all internal details immediately.

What to learn:
- Which operations exist.
- Which mutations are guarded by permission checks.
- Which queries return raw Prisma reads versus service-driven flows.
- How pagination and derived fields are handled.

After this stage, you should understand:
- The main API surface area.
- Which operations are "simple CRUD-ish" and which trigger richer domain behavior.
- Which invariants are enforced at the boundary versus deeper in services.

Suggested tracing exercise:
- Find the `completeCheckout` mutation and list every layer it passes through before touching the database.

## Stage 4: Learn The Core Commerce Services

Read in this order:
- `src/lib/commerce/helpers.ts`
- `src/lib/commerce/catalog.ts`
- `src/lib/commerce/webhooks.ts`
- `src/lib/commerce/checkout.ts`
- `src/lib/commerce/orders.ts`

Why this order:
- `helpers.ts` gives vocabulary.
- `catalog.ts` is the gentlest business logic file and teaches the style of service functions.
- `webhooks.ts` introduces idempotency and event delivery patterns used elsewhere.
- `checkout.ts` is the first high-complexity transactional flow.
- `orders.ts` builds directly on checkout behavior and is the most consequential state transition file.

What to learn:
- Where business rules live.
- Which operations are transactional.
- How stock moves from available to reserved to allocated to fulfilled.
- How totals are recalculated and why the server owns that logic.
- How webhook deliveries are queued rather than sent inline.

After this stage, you should understand:
- The most important execution flows in the codebase.
- Where race-condition risk lives.
- Why some code paths recompute state instead of trusting earlier values.

Suggested tracing exercises:
- Trace one checkout line quantity change through reservations and totals.
- Trace one order fulfillment through stock updates and order status changes.
- Trace one webhook event from enqueue to retry.

## Stage 5: See How The Admin UI Uses The Services

Read:
- `src/app/admin/layout.tsx`
- `src/app/admin/actions.ts`
- `src/app/admin/page.tsx`

Optional follow-up:
- `src/app/admin/products/page.tsx`
- `src/app/admin/orders/page.tsx`

Why this comes after services:
- The UI is easier to understand once you already know what the services are doing.
- Otherwise, it is tempting to overestimate how much logic lives in the pages themselves.

What to learn:
- How server actions act as a write boundary for the admin UI.
- Which pages read directly with Prisma.
- How revalidation is used after mutations.

After this stage, you should understand:
- Why the dashboard feels thin.
- How the team separated display concerns from mutation orchestration.
- Where you would add a new admin workflow.

Suggested tracing exercise:
- Trace "fulfill one order line" from the form in the orders page to the service function that changes stock.

## Stage 6: Learn From The Tests

Read:
- `src/lib/commerce/commerce.test.ts`

Why this is last:
- Tests are easier to learn from once you already know the structure.
- At this stage, the tests become a compressed guide to the team's risk model.

What to learn:
- Which scenarios the codebase considers essential.
- How the seeded data supports test setup.
- Which invariants are worth protecting when you change the code.

After this stage, you should understand:
- The minimum safety net the current team expects.
- Which bugs are considered expensive or likely enough to deserve regression tests.

Suggested tracing exercise:
- Pick one failing test idea that is not present yet, then identify which service file would need the new coverage.

## Fastest High-Leverage Path If You Only Have One Hour

Read:
1. `prisma/schema.prisma`
2. `src/lib/auth.ts`
3. `src/graphql/schema.ts`
4. `src/lib/commerce/checkout.ts`
5. `src/lib/commerce/orders.ts`

If you do only that, try to answer these questions:
- How does the app know who the caller is?
- How does the app decide whether a product can be bought in a channel?
- When does stock become reserved, allocated, and consumed?
- What makes checkout completion safe or unsafe?

## Common Mistake While Reading

A junior developer can easily assume:
- Pages are the main logic.
- GraphQL resolvers are the main logic.
- Prisma model names tell the whole story.

In this repo, those assumptions are only partly true.

The better model is:
- Pages and resolvers expose workflows.
- Service files implement workflows.
- The schema defines the shapes those workflows must preserve.
