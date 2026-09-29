# System design follow-ups

Each answer starts from what this code does today, then names the trade-off.

## What it looks like today

```
  client
    |
    | POST /api/graphql
    v
+---------------------------------------------------+
| src/app/api/graphql/route.ts                       |
|  guardQuerySize: reject body > 25_000 chars        |
|  context: authenticateRequest(request) -> actor    |
|           requestId = randomUUID()                 |
+----------------------+-----------------------------+
                       |
                       v
+---------------------------------------------------+
| src/graphql/schema.ts   (thin resolvers only)      |
|  createFulfillment(...)  -> orders.createFulfillment|
|  refundOrder(...)        -> orders.refundOrder      |
+----------------------+-----------------------------+
                       |
                       v
+---------------------------------------------------+
| src/lib/commerce/orders.ts                          |
|                                                     |
|  shape guards (no DB read)  ---- 400 --------------->|
|                                                     |
|  prisma.$transaction(tx => {                        |
|     load order  ---- 404 -------------------------->|
|     assertPermission ---- 403 --------------------->|
|     state / allocation / balance ---- 409 --------->|
|     idempotency lookup ---- 409 IDEMPOTENCY_CONFLICT>|
|     writes: stock, stockMovement, reservation,      |
|             orderLine, order, refund, payment,      |
|             auditLog, webhookDelivery (PENDING)     |
|  })                                                 |
+----------------------+-----------------------------+
                       |
                       v
           SQLite file (better-sqlite3 adapter)
                       |
                       v
     WebhookDelivery rows, drained later by
     processPendingWebhookDeliveries()
```

The important structural facts: one process, one SQLite file, one transaction per command, and side effects to the outside world are queued as rows rather than sent inline.

## 1. Make it multi-tenant. What already exists and what is missing?

Channels are already the tenancy axis. Every order carries a `channelId`, and `assertPermission(actor, "manage_orders", order.channelId)` runs on the loaded row (`src/lib/commerce/orders.ts:294`), so the check is against the tenant of the data, not a tenant the client claimed. `hasPermission` resolves it at `src/lib/rbac.ts:66-74`: no channel argument means the permission alone suffices, `INSTANCE_ADMIN` bypasses, and otherwise an actor with an empty `channelAccess` list is treated as having access to all channels.

That last clause is the weak point at scale. "Empty means all" is convenient for seeding and dangerous in production, because a newly created actor with no channels assigned is maximally privileged rather than minimally. The other gap is read paths: `listOrders` still has global permission behavior with no separate channel filter, so authorization is per-command rather than enforced at the query layer.

Trade-off: the clean fix is a mandatory tenant predicate applied in one place, either Prisma client extensions or row-level security if this moved to Postgres. That costs a real refactor and makes cross-tenant admin tooling harder, which is presumably why the per-command check was chosen first.

## 2. Two writers fulfil the same order at once. What happens?

Today, nothing bad, because there is one process and SQLite serialises writers. The code is nevertheless not written for concurrency. `createFulfillment` reads the order with its reservations at `src/lib/commerce/orders.ts:278-288` and then decides, and although that read is on the `tx` client, SQLite's default isolation does not give you the row locks you would want under Postgres.

Move this to Postgres with two application instances and the dangerous shape becomes visible: two transactions both read a reservation of 2, both compute `allocated >= 1`, both decrement. The targeted fix is a `SELECT ... FOR UPDATE` on the reservation rows for the order, which in Prisma means `$queryRaw` since the query builder does not express it. The broader fix is to make stock decrements conditional writes that fail when the row moved, then retry.

Trade-off: pessimistic locking on reservations serialises fulfilment per order, which is fine (one order is not a hot row) but it is a real change in failure modes, because you now have lock waits and deadlock potential across the order/stock ordering. Optimistic retry keeps throughput but pushes retry logic into every caller.

## 3. Idempotency across many instances.

`createPaymentTransaction` does `findUnique` then `create` (`src/lib/commerce/webhooks.ts:68-94`). Two instances presenting the same brand-new key can both see no row and both insert. The database catches it, because `idempotencyKey String @unique` (`prisma/schema.prisma:643`), but the code does not catch the violation, so the loser sees a raw Prisma `P2002` rather than a replay.

The fix is insert-first, catch `P2002`, re-read, compare identity, return the stored result. The wrinkle worth naming in an interview: a constraint violation aborts the enclosing transaction, so the recovery read cannot happen on the same `tx`. Either the insert moves out of the transaction, or the whole command is retried at a higher level.

Trade-off: insert-first is correct under concurrency and slightly worse on the happy path for replays, because the common "this key was already used" case now costs a failed insert rather than a cheap lookup. Keeping both, a lookup first and a `P2002` catch as the backstop, is what most production systems do.

## 4. Background jobs. Webhooks today, and at volume.

Side effects are already outboxed. `enqueueWebhookEvent` writes `WebhookDelivery` rows with status `PENDING` and an HMAC-SHA256 signature computed at write time (`src/lib/commerce/webhooks.ts:41-51`), inside the same transaction as the business write. That is the right shape: either the order changed and the delivery row exists, or neither. Delivery happens later in `processPendingWebhookDeliveries`.

At volume the gaps are the ones any outbox has. There is no visible per-row lease or claim, so two workers polling the same `PENDING` rows will both send. There is no backoff schedule column, so retry policy lives in the drainer rather than the row. And the payload is serialized at enqueue time, which is correct for signature stability but means a payload-format change cannot be applied to queued rows.

Trade-off: adding a `lockedUntil` and `attempts` column plus a claim update is cheap and converts at-least-once-with-duplicates into at-least-once-with-bounded-duplicates. True exactly-once at the receiver is the receiver's job, which is why the signature and an event id matter more than the sender's bookkeeping.

## 5. Pagination when `listOrders` has to return from a million rows.

The GraphQL surface exposes order listing without a cursor discipline, which is workable at seed scale and not at a million. Offset pagination degrades because the database still walks the skipped rows, and it is unstable: an order created while the user pages will shift every subsequent page.

The answer is keyset pagination on a stable, indexed, unique ordering. `createdAt` alone is not unique, so the cursor is the pair `(createdAt, id)` and the predicate is "createdAt less than the cursor's, or equal with a smaller id", with a composite index on `(channelId, createdAt, id)` so the tenant filter and the sort are the same index.

Trade-off: keyset gives up random page access. You cannot jump to page 500, and product often wants a total count, which is the other expensive query. The usual compromise is keyset for the list plus an approximate or cached count.

## 6. Authentication. What is here and what is missing?

`authenticateRequest` runs once per request in the Yoga context factory (`src/app/api/graphql/route.ts:17-24`), and the resulting actor is the only thing passed down. Actors are a union: users with a role and a `channelAccess` list, and apps with an explicit `scopes` array (`src/lib/rbac.ts:54-60`). The dependency list includes `jose` and `bcryptjs`, so tokens and password hashing are real rather than stubbed.

Missing for production: there is no rate limiting, no revocation list for app tokens, and `maskedErrors: false` is set unconditionally at `src/app/api/graphql/route.ts:15`, which is right for a learning repository and wrong in production, because it returns internal error messages to the client. The one guard that does exist is a crude but effective size limit: request bodies over 25,000 characters get `QUERY_TOO_COMPLEX` (`src/app/api/graphql/route.ts:27-40`).

Trade-off: a character limit is a blunt instrument compared with query depth and complexity analysis, but it costs one `text()` read and stops the obvious abuse. Real complexity scoring requires parsing every query, which is per-request work you pay always to stop an attack you see rarely.

## 7. Observability. What would you add first?

There is one thread to pull: `requestId = randomUUID()` already exists on the context. Today it is generated and not used for much. Threading it into the `AuditLog` rows that `createFulfillment` writes, and into every error, gives you a single correlation key from HTTP request to database row.

After that, the metrics that matter here are domain-shaped rather than generic: counts by `AppError.code`, because `IDEMPOTENCY_CONFLICT` rising means a client is reusing keys wrongly while `INSUFFICIENT_STOCK` rising means an inventory problem, and the two need different humans. Add the `WebhookDelivery` queue depth and oldest `PENDING` age, because an outbox that stops draining is silent by construction.

Trade-off: structured logging inside transactions is tempting and wrong, because the log line is written whether the transaction commits or rolls back. Log after the transaction resolves, or emit from the `AuditLog` rows that the transaction wrote.

## 8. Port it to ASP.NET Core with EF Core. What changes and what does not?

The domain functions port almost literally. `prisma.$transaction(async tx => ...)` becomes an explicit `IDbContextTransaction` with `SaveChangesAsync` inside it, and the "same `tx` client for decision and write" rule becomes "same `DbContext` instance". `AppError(message, code, status)` becomes an exception type plus an exception filter or middleware that maps it to a `ProblemDetails` response, which is closer to what this codebase wants than the GraphQL error extension it currently uses.

Two things change materially. The idempotency pattern gets better, because the idiomatic .NET approach is already insert-then-catch: attempt `SaveChangesAsync`, catch `DbUpdateException`, inspect the inner provider exception for a unique-violation, re-read. And the money handling gets a decision to make, because C# has `decimal` and the temptation is to use it, whereas this codebase's integer minor units are the safer choice and should survive the port.

What does not change: the ordering rule in `refundOrder`, replay before state. That is a property of the protocol, not of the runtime.
