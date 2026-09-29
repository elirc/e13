# `src/app/admin/actions.ts`

## What This File Is For

This file collects server actions for the admin dashboard. It is a UI-to-service orchestration layer.

## Why This File Matters

This file is important because it shows how the admin UI performs writes:
- forms submit here
- actions normalize form data
- actions call service functions
- actions trigger cache revalidation

This is a common pattern in App Router codebases, and it is worth learning well.

## Key Exports / Main Units

- `saveChannelAction`
- `saveWarehouseAction`
- `assignWarehouseAction`
- `saveProductAction`
- `adjustStockAction`
- `cancelOrderAction`
- `refundOrderAction`
- `fulfillOrderAction`
- `createPromotionAction`
- `createVoucherAction`
- `createAppAction`
- `createWebhookAction`

Important helpers:
- `toOptionalString`
- `toNumber`

## How It Works

Each action follows a similar pattern:
1. read `FormData`
2. normalize raw strings into the shapes expected by services
3. call one or more service functions
4. call `revalidatePath` on affected routes

`saveProductAction` is a good example:
- it first upserts the product
- then optionally publishes the first variant into a channel
- then revalidates relevant admin pages

This file does not hold much domain logic, but it does hold important orchestration and data-shaping logic.

## How It Connects To Other Files

Inbound:
- Admin pages use these actions as form targets.

Outbound:
- Delegates almost all real work to `src/lib/commerce`.
- Depends on Next.js cache revalidation.

## Important Design Choices

- One shared action file centralizes admin writes.
- Actions intentionally convert loose form input into more explicit service input.
- Cache revalidation is explicit and route-targeted.

Tradeoff:
- Centralization is great for auditing write paths.
- The file can become crowded if too many unrelated workflows accumulate here.

## Things A Junior Dev Should Notice

- Form input is stringly typed by default; these helpers are doing important cleanup work.
- Some actions call service functions without passing an authenticated actor through.
- Revalidation decisions are part of the feature behavior, not just UI polish.

## Code Review Lens

Focus on:
- whether inputs are normalized safely
- whether the right pages are revalidated after a mutation
- whether the action is staying thin or absorbing domain logic
- whether security expectations are being enforced consistently

Subtle bugs:
- parsing empty strings into `0` or `null` in ways that change meaning
- forgetting to revalidate the page that displays the updated data
- calling a powerful service without thinking about permission propagation

## Common Change Scenarios

- Add a new admin form workflow.
  Also inspect whether an existing service should be reused or whether a new service function is warranted.

- Tighten validation on numeric fields.
  Also inspect the related GraphQL mutations and service-level validation for consistency.

- Add optimistic-feeling UI refresh behavior.
  Also inspect which routes actually need revalidation.

## Suggested Exercises

- Pick one form in the admin UI and trace its input values through this file into a service call.
- Identify one action where stronger input validation would be helpful.
- Explain why `revalidatePath` belongs here rather than inside the service layer.

## Observed Facts vs Inference

Observed from code:
- This file is the main write boundary for admin pages.
- It normalizes form input and revalidates pages after mutations.

Inference / likely intent:
- The team wants admin pages to stay simple and keep mutation orchestration in one place.
