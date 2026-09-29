# `src/graphql/schema.ts`

## What This File Is For

This file defines the GraphQL contract and the resolver layer that connects that contract to the rest of the system. It is an API schema plus orchestration boundary.

## Why This File Matters

This is one of the best files for learning the system because it answers two big questions:
- what operations does the app expose?
- which of those operations are simple reads versus real workflows?

It also teaches how a thin resolver layer should look in a service-oriented application.

## Key Exports / Main Units

- `GraphQLContext`: per-request context shape
- `typeDefs`: GraphQL schema string
- `resolvers`: resolver implementation map
- `schema`: executable GraphQL schema

Important resolver clusters:
- `Query`
- `Mutation`
- field resolvers on `User`, `ProductVariant`, `Checkout`, `Customer`, and `App`

## How It Works

The file has two jobs:

### 1. Define the API contract

Observed from code:
- The schema exposes major commerce capabilities: channels, products, customers, checkout, orders, promotions, apps, and webhooks.
- Mutations often line up with service functions rather than raw model CRUD.

### 2. Translate API calls into service calls

Resolver style in this file is mostly:
1. require an actor if needed
2. apply rate limits or permission checks
3. call a service or direct Prisma query
4. shape connection responses or derived fields

Examples:
- `completeCheckout` rate-limits, then calls the order service.
- `publishVariantInChannel` checks permission, calls the catalog service, then re-reads the variant.
- `dashboardSnapshot` checks permission and delegates to a service.

Notable pattern:
- some read resolvers query Prisma directly
- richer write flows delegate to `src/lib/commerce`

## How It Connects To Other Files

Inbound:
- Used by `src/app/api/graphql/route.ts`.

Outbound:
- Calls auth helpers indirectly through context shape.
- Depends heavily on `src/lib/commerce`.
- Uses `assertPermission` and `assertRateLimit`.
- Uses `prisma` directly for some simpler reads and field resolvers.

## Important Design Choices

- GraphQL schema and resolver implementation live in one file for simplicity.
- Resolvers are mostly orchestration, not heavy business logic.
- Pagination is implemented with cursor encoding helpers instead of exposing raw database cursors.
- Some enum-like inputs are accepted as strings and then mapped into Prisma enums.

Tradeoffs:
- One-file schema/resolver setup is easy to find but will grow large as the API expands.
- String-to-enum mapping is convenient, but it deserves validation scrutiny.

## Things A Junior Dev Should Notice

- This file is large because it is a central contract, not because it should own all behavior.
- Direct Prisma reads in resolvers are okay when the logic is simple, but domain workflows should still go through services.
- Rate limiting is applied on a few hot mutations, not universally.
- Field resolvers sometimes repair storage decisions, for example parsing JSON text into arrays.

## Code Review Lens

Focus on:
- whether the resolver is doing orchestration or sneaking in business logic
- whether auth and permission checks happen before sensitive operations
- whether new API fields are consistent with real backend invariants
- whether returned data reflects committed server truth

Subtle bugs:
- adding a mutation that calls a service but forgets the permission check
- exposing raw storage format instead of parsed/normalized data
- mapping strings to enums without handling invalid input explicitly

## Common Change Scenarios

- Add a new mutation for a new workflow.
  Also inspect which service should own the actual behavior and which permission it needs.

- Add a new derived field.
  Also inspect whether it should be computed in the resolver, the service, or persisted.

- Tighten auth around a query.
  Also inspect admin server actions if the same data is visible there.

## Suggested Exercises

- Pick one mutation that calls a service and identify every protection it applies before the call.
- Compare one query that reads Prisma directly with one mutation that delegates to a service. Explain why the styles differ.
- Find one place where JSON text is parsed for the API response and explain why that parsing is not done in the database layer.

## Observed Facts vs Inference

Observed from code:
- The file defines GraphQL types and resolvers for the whole exposed API.
- Writes usually delegate to commerce service functions.
- Permissions and rate limits are checked at many mutation boundaries.

Inference / likely intent:
- The team wants the GraphQL layer to be the public contract, but not the main home of business rules.
