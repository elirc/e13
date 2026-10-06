# Practice

Ten exercises, easiest first. 1-5 run in the **harness loop** (Node only, see
04). 6-9 run in the **integration loop** (`npm ci`, `npx prisma generate`,
`npx vitest run src/lib/commerce/commerce.test.ts`). 10 is a design change.

Rules for every exercise:

- Predict the result **before** you run anything. Write the prediction down.
- Keep harness files outside the repo. Run them from the e13 root.
- Integration tests go inside the existing `describe("commerce flows", ...)` in
  `src/lib/commerce/commerce.test.ts`, so they can use its module-level helpers
  `createReadyCheckout(quantity)` and `getAdminActor()` and inherit the
  temp-database fixture. The seed has **no orders**: every test creates its
  own with `createReadyCheckout` + `completeCheckout`.
- Pass `actor` to every command call. Without it, anything that reaches the
  transaction fails with `FORBIDDEN` 403 before the guard you meant to test.

Solutions are in [06-SOLUTIONS-AND-REVIEW](06-SOLUTIONS-AND-REVIEW.md).

---

## Exercise 1 - Run the guard harness (easy, 10 min)

**Goal.** See which inputs `createFulfillment` and `refundOrder` reject before
touching the database.

Copy `command-guards.test.mjs` from 04 and run it. For each of the seven
rejected fulfillment inputs, find the exact line in `orders.ts:262-275` that
throws.

**Hint.** Two different messages are possible for a bad line; which condition
in the `if` at line 268 catches a blank id?

**Check.** `node --test ../e13-harness/command-guards.test.mjs` prints
`# pass 9` and `# fail 0`, and you can name the throwing line for each case.

## Exercise 2 - Edge inputs (easy, 20 min)

**Goal.** Extend the harness with one test containing these cases, predicting
each outcome first:

| Input to `createFulfillment` | Your prediction |
|---|---|
| `[null]` | |
| `[{ orderLineId: 42, quantity: 1 }]` | |
| `[{ orderLineId: "a", quantity: Infinity }]` | |
| `[{ orderLineId: "a", quantity: "2" }]` | |
| `"not-an-array"` | |
| `[{ orderLineId: "a", quantity: 1 }, { orderLineId: " a", quantity: 1 }]` | |
| `[{ orderLineId: "a", quantity: 1 }, { orderLineId: "a", quantity: 0 }]` - which message? | |

Also: does `refundOrder("o", Number.MAX_SAFE_INTEGER, null, "k")` pass the
pre-transaction guards?

**Hint.** The loop checks the id condition before the quantity condition, and
it stops at the first throw. `" a"` is not blank.

**Check.** Your new test passes (`# pass 10`). The `" a"` case and the
`MAX_SAFE_INTEGER` refund both reach `"PASSED_PRE_TRANSACTION_GUARDS"`.

## Exercise 3 - Money helpers (easy-medium, 20 min)

**Goal.** Prove the two money properties from 02 against the real
`src/lib/commerce/helpers.ts`.

Create `../e13-harness/money.test.mjs`:

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

// Load the real helpers.ts; its one Prisma import is replaced by a stub enum.
const src = readFileSync("src/lib/commerce/helpers.ts", "utf8")
  .replace(/^import .*$/gm, "")
  .replace(/^export (?=function)/gm, "");
const DiscountValueType = { PERCENTAGE: "PERCENTAGE", FIXED: "FIXED" };
const { apportionAmount, calculateDiscount } = new Function(
  "DiscountValueType",
  stripTypeScriptTypes(src) + "\nreturn { apportionAmount, calculateDiscount };",
)(DiscountValueType);

// TODO 1: assert where the remainder goes for apportionAmount(100, [1, 1, 1])
// TODO 2: for many totals, assert the parts of apportionAmount(total, [3, 5, 11, 2]) sum to total
// TODO 3: predict, then assert, calculateDiscount(999, "PERCENTAGE", 15) and calculateDiscount(500, "FIXED", 800)
```

**Hint.** Read `helpers.ts:53-76`. `Math.round(149.85)` is 150.

**Check.** Three tests pass; `apportionAmount(100, [1, 1, 1])` deep-equals
`[33, 33, 34]`; the sum test loops over at least 50 totals.

## Exercise 4 - Pin the RBAC rules (medium, 30 min)

**Goal.** Turn `rbac.ts:54-75` into five executable facts.

Load the real file the same way:

```js
class AppError extends Error {
  constructor(message, code = "APP_ERROR", status = 400) { super(message); this.code = code; this.status = status; }
}
const src = readFileSync("src/lib/rbac.ts", "utf8")
  .replace(/^import .*$/gm, "")
  .replace(/^export (?=function|const)/gm, "");
const { hasPermission, assertPermission } = new Function(
  "AppError",
  stripTypeScriptTypes(src.replace(/^export type[\s\S]*?;\n\n/gm, "")) + "\nreturn { hasPermission, assertPermission };",
)(AppError);
const user = (role, channelAccess = []) => ({ kind: "user", id: "u1", email: "u@x.test", role, channelAccess });
```

Write one test for each:

1. `null` actor -> `false`, and `assertPermission(undefined, ...)` throws `{ code: "FORBIDDEN", status: 403 }`.
2. `CATALOG_MANAGER` lacks `manage_orders`; `ORDER_MANAGER` with `["ch-a"]` has it in `ch-a` but not `ch-b`.
3. `CUSTOMER_SUPPORT` with `channelAccess: []` - can it `manage_orders` in `"any-channel"`?
4. `INSTANCE_ADMIN` with `["ch-a"]` in `ch-b`.
5. An app actor `{ kind: "app", scopes: ["manage_apps"], channelAccess: [] }`: `manage_orders` vs `manage_apps`.

**Check.** `# pass 5`. In one sentence, state what an empty `channelAccess`
means and point to the line that decides it.

## Exercise 5 - Diagnose the admin order forms (medium, 30 min, reading)

**Goal.** Explain, from code alone, what happens when a logged-in admin
submits the **Refund** form on `/admin/orders`.

Follow: `src/app/admin/orders/page.tsx:75` (`<form action={refundOrderAction}>`)
-> `src/app/admin/actions.ts:110-119` -> `refundOrder` -> `orders.ts:549`.

**Hint.** Count the arguments `refundOrderAction` passes to `refundOrder`, and
compare with its signature at `orders.ts:528`. Then look at the
`idempotencyKey` it builds.

**Check.** Your write-up names (a) the error code and status the admin gets,
using your Exercise 4 test 1 as evidence; (b) the same problem in
`fulfillOrderAction` and `cancelOrderAction`; (c) what
`` `refund:${orderId}:${Date.now()}` `` would do to a double-clicked refund
*once (a) is fixed*.

## Exercise 6 - Relation guards inside the transaction (medium, 45 min)

**Goal.** Cover the three in-transaction rejections of `createFulfillment`
and prove each leaves rows unchanged.

Arrange one order of quantity 1 (`createReadyCheckout(1)` + `completeCheckout`)
and a second order to steal a line id from. Create an empty second warehouse
with `prisma.warehouse.create({ data: { slug: "empty-wh", name: "Empty", street1: "1 A St", city: "Reno", postalCode: "89501", countryCode: "US" } })`.

| Call | Expected `code` / `status` |
|---|---|
| line from the *other* order, quantity 1 | ? |
| own line, quantity 2 (order line has 1) | ? |
| own line, quantity 1, the empty warehouse | ? |

**Hint.** `orders.ts:303-320`, in order. All three opened a transaction; why
does none of them leave a `Fulfillment` row?

**Check.** One new test asserts all three with `rejects.toMatchObject({ code, status })`
and finishes with `expect(after).toEqual(before)`, where both snapshots are
`JSON.parse(JSON.stringify(...))` of the order with `lines`,
`stockReservations: { include: { stock: true } }` and `fulfillments`. It
passes under `-t`.

## Exercise 7 - The refund ledger, including what does *not* change (medium, 30 min)

**Goal.** After refunding 40 then 60 from a captured 100, assert the state of
**both** the payment and the order.

**Hint.** The existing test sets `amountCaptured: 100` directly
(`commerce.test.ts:318`) because the real order total is not 100. Then read
`orders.ts:606-622`: which order column does a refund update? Check
`OrderStatus` in `schema.prisma:38-46` before you assert anything about
`order.status`.

**Check.** Your test asserts `payment.amountCaptured === 0`,
`payment.status === "REFUNDED"`, `order.paymentStatus === "REFUNDED"`,
`order.status === "UNFULFILLED"`, and two `Refund` rows - and passes.

## Exercise 8 - A key from another operation kind (medium-hard, 30 min)

**Goal.** Prove the `kind` comparison in `orders.ts:558` is live, using keys
the app itself created.

**Hint.** `createReadyCheckout` authorizes with key `` `payment:${checkoutToken}` ``
(`commerce.test.ts:102`); `completeCheckout` captures with
`` `${idempotencyKey}:capture` `` (`orders.ts:170`). Both rows live on the
same payment as your refund will.

**Check.** Refunding 40 with each of those two keys rejects with
`{ code: "IDEMPOTENCY_CONFLICT", status: 409 }`, and the `Refund` count for
the order stays 0.

## Exercise 9 - Replay the refund that emptied the payment (hard, 45 min)

**Goal.** Write the test that 04's lab 4 showed is missing.

Refund the full 100 with key `"full"`, then call it again identically.

**Check, part 1.** The retry resolves; `Refund` and `PaymentTransaction`
counts for the payment, and `payment.amountCaptured` (0), are unchanged.
**Check, part 2.** Temporarily move the balance check above the
`existingTransaction` lookup in `orders.ts`; your test now fails with
`INVALID_REFUND`. Restore with `git checkout -- src/lib/commerce/orders.ts`
and confirm it is green again.

## Exercise 10 - Fix the admin actions (hard, 1-2 h, design + code on your own branch)

**Goal.** Make the three order forms from Exercise 5 work without weakening
authorization, and make a double-submitted refund safe.

**Hints.**
- `getSessionActor()` (`src/lib/auth.ts:127`) already resolves the logged-in
  user; `src/app/admin/layout.tsx:18-21` uses it to guard *rendering*, which
  does not protect a server action that is invoked directly.
- A stable idempotency key must exist before the first submit, so it has to
  come from the rendered form (for example a hidden input generated when the
  page renders), not from `Date.now()` at submit time.

**Check.** `actions.ts` passes a resolved actor to `createFulfillment`,
`refundOrder` and `cancelOrder`; no key is derived from the clock; `npx tsc --noEmit`
is clean; and a reviewer can point to the line where an unauthenticated call
is rejected. Do not commit this to `main` - it is your exercise branch.
