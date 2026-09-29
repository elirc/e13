# `src/lib/commerce/webhooks.ts`

## What This File Is For

This file handles event delivery support and payment transaction idempotency helpers. It is an integration/event adapter plus a small domain-support module.

## Why This File Matters

It teaches a pattern junior developers should learn early:
- persist the intention to deliver an event
- attempt delivery separately
- make retries explicit

It also contains idempotent payment-transaction recording, which is a critical reliability technique.

## Key Exports / Main Units

- `enqueueWebhookEvent`
- `createPaymentTransaction`
- `processPendingWebhookDeliveries`
- `verifyWebhookSignature`
- `getPendingWebhookCount`
- `assertWebhookResult`

## How It Works

### Event enqueueing

`enqueueWebhookEvent`:
1. finds active apps with matching active webhooks
2. filters by channel scope when relevant
3. serializes the payload
4. signs it with the webhook secret
5. creates `WebhookDelivery` rows in the database

### Payment transaction idempotency

`createPaymentTransaction`:
- checks whether an `idempotencyKey` already exists
- returns the existing transaction if so
- otherwise creates a new one

### Delivery processing

`processPendingWebhookDeliveries`:
- fetches pending or retryable failed deliveries
- sends them using `fetch`
- stores response details
- increments attempts
- schedules exponential-backoff retries on failure

## How It Connects To Other Files

Inbound:
- Checkout and order services call `enqueueWebhookEvent`.
- Payment-related service code calls `createPaymentTransaction`.
- Dashboard summary code calls `getPendingWebhookCount`.
- Tests verify signature and retry behavior here directly.

Outbound:
- Uses Prisma for event persistence.
- Uses JSON helpers for app channel scope parsing.

## Important Design Choices

- Delivery attempts are not embedded directly in critical business transactions.
- The stored payload is the same payload that gets signed and sent, which is important for signature correctness.
- Delivery results include response body and status, which helps debugging.

Tradeoffs:
- This is safer than "fire and forget," but it is still a simple implementation. There is no dedicated worker process yet.

## Things A Junior Dev Should Notice

- `createPaymentTransaction` is not just a webhook concern; it is also a money-safety primitive.
- Channel scoping is enforced again here for event delivery.
- Retry timing is computed from `attemptCount`, so off-by-one thinking matters.

## Code Review Lens

Focus on:
- whether events are persisted before external network work happens
- whether idempotency assumptions are backed by unique constraints
- whether retry state transitions are correct
- whether secrets and signatures are handled consistently

Subtle bugs:
- signing a different payload than the one sent
- retrying non-retryable states forever
- delivering events to apps outside their intended channel scope
- treating a duplicate idempotency key as an error instead of a safe repeat

## Common Change Scenarios

- Add more event types.
  Also inspect service call sites that should enqueue them.

- Add dead-letter or max-attempt handling.
  Also inspect schema fields and dashboard observability needs.

- Replace direct processing with a worker.
  Also inspect how pending deliveries are selected and locked.

## Suggested Exercises

- Trace one `ORDER_CREATED` event from service call to stored webhook delivery row.
- Explain why signature verification depends on using the exact serialized payload.
- Propose one improvement for distributed retry safety.

## Observed Facts vs Inference

Observed from code:
- Webhook deliveries are stored in the database and processed later.
- Payment transactions are protected by unique idempotency keys.

Inference / likely intent:
- The team wants reliability and debuggability without yet introducing separate queue infrastructure.
