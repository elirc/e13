# `src/app/api/graphql/route.ts`

## What This File Is For

This file is the HTTP entry point for the GraphQL API. It is a transport boundary.

## Why This File Matters

It is important because it shows what happens before GraphQL business logic runs:
- request guardrails
- auth context construction
- request ID assignment

A junior developer should learn to see files like this as "boundary code," not as the place where domain rules belong.

## Key Exports / Main Units

- `GET(request)`
- `POST(request)`
- `guardQuerySize(request)`
- the local `yoga` server instance

## How It Works

The file builds a GraphQL Yoga server configured with:
- the executable schema from `src/graphql/schema.ts`
- a context factory that authenticates the caller and generates a request ID

Before forwarding requests to Yoga, `GET` and `POST` call `guardQuerySize`.

Observed from code:
- Requests with raw bodies over 25,000 characters get a 413 response with a GraphQL-style error payload.
- Both GET and POST attach an `x-request-id` header to the response.

## How It Connects To Other Files

Inbound:
- Next.js routes `/api/graphql` traffic here.

Outbound:
- Calls `authenticateRequest` from `src/lib/auth.ts`.
- Uses `schema` from `src/graphql/schema.ts`.

## Important Design Choices

- Request-size protection is done at the route boundary rather than in individual resolvers.
- Auth context is built once per request and passed downward.
- The route stays intentionally thin; it does not know commerce details.

Tradeoff:
- The current "complexity limit" is a body-size guard, which is simpler than true GraphQL query-cost analysis but less precise.

## Things A Junior Dev Should Notice

- The route is responsible for HTTP concerns, not business concerns.
- The request ID is useful for observability, even though the rest of the stack does not yet log with it.
- `maskedErrors: false` means internal errors can surface more directly than in a hardened production setup.

## Code Review Lens

Focus on:
- whether new boundary protections belong here
- whether auth context is still built consistently
- whether changes preserve the thin-boundary style

Subtle bugs:
- reading the request body in a way that prevents later consumers from reading it
- adding business logic here that then has to be duplicated for non-GraphQL entry points
- treating request size as equivalent to semantic query complexity

## Common Change Scenarios

- Add tracing or structured logging.
  Also inspect how request IDs might be threaded into deeper layers.

- Add stricter GraphQL abuse protection.
  Also inspect `src/graphql/schema.ts` and possibly GraphQL Yoga features.

- Add another auth mechanism.
  Also inspect `src/lib/auth.ts`.

## Suggested Exercises

- Trace one GraphQL POST request from this file into a resolver.
- Explain why `request.clone()` is used in `guardQuerySize`.
- Propose one improvement to query protection that is more semantic than raw body length.

## Observed Facts vs Inference

Observed from code:
- This file creates the Yoga server, authenticates the request, checks raw payload size, and handles GET/POST.

Inference / likely intent:
- The team wants a small, auditable API boundary and plans to keep business rules deeper in the stack.
