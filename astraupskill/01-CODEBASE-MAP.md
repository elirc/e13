# Codebase map

## Stack in one line

Next.js 16 App Router (`src/app`), Prisma 7 with the `better-sqlite3` driver
adapter (`src/lib/prisma.ts`), a GraphQL Yoga endpoint (`src/app/api/graphql/route.ts`),
Vitest for tests. All domain logic lives in `src/lib/commerce/`; the pages and
the GraphQL resolvers are thin callers.

## Who owns what

| File | Lines | Owns |
|---|---:|---|
| `prisma/schema.prisma` | 827 | 46 models, 12 enums. Money columns are `Int` (minor units). |
| `prisma/seed.ts` | 383 | One `INSTANCE_ADMIN` user (`admin@northstar.test`), channel `north-america`, warehouse `la-fc`, variant `NS-HOODIE-BLK-M` with stock 40. **No orders.** |
| `scripts/db-push.ts` | 40 | Deletes the SQLite file and applies `prisma migrate diff --from-empty` SQL. `npm run db:push`. |
| `src/lib/env.ts` | 7 | `DATABASE_URL` with fallback `file:./dev.db`. Read once, at import. |
| `src/lib/prisma.ts` | 25 | The singleton `PrismaClient`, built from `env.databaseUrl`. |
| `src/lib/errors.ts` | 14 | `AppError(message, code, status)` - every domain failure. |
| `src/lib/rbac.ts` | 81 | Role -> permission table, `hasPermission`, `assertPermission`. |
| `src/lib/auth.ts` | 240 | Password login, session JWT (`jose`), `authenticateRequest` for app tokens / bearer / cookie. |
| `src/lib/rate-limit.ts` | 36 | In-memory fixed-window limiter (`assertRateLimit`). |
| `src/lib/commerce/helpers.ts` | 106 | Input **types** (`FulfillmentLineInput`, ...) and pure money helpers (`calculateDiscount`, `apportionAmount`). No I/O. |
| `src/lib/commerce/catalog.ts` | 419 | Channels, warehouses, products, stock adjustments, promotions, app/webhook registration. |
| `src/lib/commerce/checkout.ts` | 761 | Checkout lifecycle, stock reservation, price recalculation, `createDummyPayment`. |
| `src/lib/commerce/orders.ts` | 684 | `completeCheckout`, `createFulfillment`, `cancelOrder`, `refundOrder`, `listOrders`. **The course's focus.** |
| `src/lib/commerce/webhooks.ts` | 205 | `enqueueWebhookEvent`, `createPaymentTransaction`, `processPendingWebhookDeliveries`, `verifyWebhookSignature`. |
| `src/lib/commerce/index.ts` | 5 | `export *` from the five commerce modules - the public surface. |
| `src/graphql/schema.ts` | 668 | SDL + resolvers; mutations call commerce functions with `context.actor`. |
| `src/app/admin/actions.ts` | 188 | Server actions behind the admin forms. |
| `src/lib/commerce/commerce.test.ts` | 398 | 11 integration tests against a temporary SQLite file. |

## Two ways into `orders.ts`

**GraphQL.** `route.ts:17-24` builds the context: `authenticateRequest(request)`
becomes `context.actor`. The `createFulfillment` resolver
(`schema.ts:590-591`) and the `refundOrder` resolver (`schema.ts:593-594`)
pass that actor straight through. Permission is then decided *inside* the
command (`orders.ts:294`, `orders.ts:549`), not in the resolver.

**Admin server actions.** `src/app/admin/orders/page.tsx` posts its forms to
`fulfillOrderAction`, `refundOrderAction` and `cancelOrderAction`
(`actions.ts:105-130`). None of them passes an actor, so the command sees
`actor === undefined` and `assertPermission` throws `FORBIDDEN`. This is a
live defect, analysed in 06.

## The order lifecycle, by table

```
Checkout --setCheckoutLine--> StockReservation(checkoutId)      stock.reserved += q
   | createDummyPayment ----> Payment + PaymentTransaction(AUTHORIZE)
   v completeCheckout (orders.ts:27)
Order + OrderLine           StockReservation(orderId)           stock.reserved -= q, allocated += q
                            PaymentTransaction(CAPTURE, key "<k>:capture")
   v createFulfillment (orders.ts:261)
Fulfillment + FulfillmentLine   reservation consumed/deleted    stock.allocated -= q, quantity -= q
                                OrderLine.quantityFulfilled += q, Order.status PARTIALLY_FULFILLED|FULFILLED
   v refundOrder (orders.ts:528)
Refund + PaymentTransaction(REFUND)   Payment.amountCaptured -= amount, Payment/Order.paymentStatus
```

Every command also writes an `AuditLog` row and calls `enqueueWebhookEvent`,
which creates `WebhookDelivery` rows (status `PENDING`) inside the same
transaction. Delivery happens later in `processPendingWebhookDeliveries`.

Two facts the arrows hide, both worth checking yourself in
`prisma/schema.prisma`:

- `OrderStatus` (`schema.prisma:38-46`) has **no** `REFUNDED` value. A refund
  changes `Order.paymentStatus` and `Payment.status`, never `Order.status`.
- `PaymentTransaction.idempotencyKey` is globally `@unique`
  (`schema.prisma:643`), across all payments and kinds. That is why a key used
  for a capture can collide with a refund.

## Read in this order

1. `prisma/schema.prisma` models `Order` (524), `OrderLine` (556), `Fulfillment`
   (578), `Payment` (617), `PaymentTransaction` (637), `StockReservation` (450).
2. `src/lib/errors.ts` and `src/lib/rbac.ts` - short, and every command uses them.
3. `src/lib/commerce/orders.ts:261-454` (`createFulfillment`) then
   `orders.ts:528-659` (`refundOrder`).
4. `src/lib/commerce/webhooks.ts:56-100` (`createPaymentTransaction`).
5. `src/lib/commerce/commerce.test.ts:1-147` - the fixture - then the tests at
   252-352 that exercise fulfillment and refunds.

While reading, keep asking one question of each command: *where is the first
line that can write a row, and has every rejectable input been rejected before
it?*
