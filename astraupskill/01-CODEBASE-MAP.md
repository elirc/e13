# Codebase map

## Read the files in this order

Read `prisma/schema.prisma` first to identify order, payment, reservation, fulfillment, audit, and webhook entities. Then read `src/lib/commerce/helpers.ts` for shared errors and transaction conventions, `catalog.ts` for channel and price rules, and `checkout.ts` for the state that order commands consume. `orders.ts` owns fulfillment and refund transitions. `webhooks.ts` owns payment transaction identity and delivery helpers, so a replay must follow its existing contract. `index.ts` exposes the public functions used by handlers and tests. The commerce test imports that public surface and uses an absolute temporary SQLite URL before importing Prisma. It pushes schema, seeds a known catalog, copies a baseline, and restores it between cases. Fulfillment should validate line identity, quantity, order state, warehouse allocation, and reservation availability before stock, reservation, audit, or webhook writes. Refund should read current remaining balance and prior key identity before mutable updates. This map is intentionally concrete: follow the actual call graph, inspect transaction callbacks, and compare exact before snapshots captured from the baseline. A changed helper is part of the production boundary even when a route only calls an index export. The same reading method transfers to other CRUD systems: locate the input parser, domain service, persistence adapter, and side-effect publisher, then ask where a rejected command can first mutate state.

## The command path in one paragraph

Checkout enters through `src/lib/commerce/checkout.ts`, which reads catalog data and writes through Prisma. Fulfillment and refunds live in `src/lib/commerce/orders.ts`; payment transaction and webhook replay helpers are in `webhooks.ts`. `index.ts` exports the command surface. The commerce test file creates a temporary database, pushes the schema, seeds a baseline, then restores that baseline between cases.

## What to look for while reading

Trace a fulfillment request from its order and line identifiers into the service. Validation must happen before the transaction writes stock, reservations, audit rows, or webhook intents. Refunds use the captured amount as the remaining refundable balance in this application. This map is a guide to the actual files, not a replacement implementation.
