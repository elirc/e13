# Solutions and review

Part 1 solves the exercises in 05. Part 2 is the review a senior engineer
would leave on this codebase *after* the change - what is still wrong, with
file:line evidence.

# Part 1 - Solutions

## Exercise 1

| Input | Throwing line | Message |
|---|---|---|
| `[]` | `orders.ts:262-264` | At least one fulfillment line is required. |
| duplicate id | `orders.ts:268-270` (`seenLineIds.has`) | ...unique order line IDs. |
| blank id `"  "` | `orders.ts:268-270` (`.trim().length === 0`) | ...unique order line IDs. |
| `0`, `1.5`, `NaN`, `MAX_SAFE_INTEGER + 1` | `orders.ts:271-273` | ...positive safe integer. |

All are `INVALID_INPUT` / 400, and all happen before `prisma.$transaction`.
The blank-id message is misleading ("unique" for a blank id) because one `if`
covers four conditions; a reviewer might ask for separate messages.

## Exercise 2

```js
test("exercise 2: edge inputs", async () => {
  await assert.rejects(createFulfillment("o", "w", [null]), { message: "Fulfillment lines must contain unique order line IDs." });
  await assert.rejects(createFulfillment("o", "w", [{ orderLineId: 42, quantity: 1 }]), { code: "INVALID_INPUT" });
  await assert.rejects(createFulfillment("o", "w", [{ orderLineId: "a", quantity: Infinity }]), { message: "Fulfillment quantity must be a positive safe integer." });
  await assert.rejects(createFulfillment("o", "w", [{ orderLineId: "a", quantity: "2" }]), { code: "INVALID_INPUT" });
  await assert.rejects(createFulfillment("o", "w", "not-an-array"), { message: "At least one fulfillment line is required." });
  // whitespace variants are DIFFERENT ids to Phase 1
  assert.equal(await createFulfillment("o", "w", [{ orderLineId: "a", quantity: 1 }, { orderLineId: " a", quantity: 1 }]), "PASSED_PRE_TRANSACTION_GUARDS");
  // the duplicate check fires before the quantity check on the second line
  await assert.rejects(createFulfillment("o", "w", [{ orderLineId: "a", quantity: 1 }, { orderLineId: "a", quantity: 0 }]), { message: /unique order line IDs/ });
  assert.equal(await refundOrder("o", Number.MAX_SAFE_INTEGER, null, "k"), "PASSED_PRE_TRANSACTION_GUARDS");
});
```

`"2"` (a string) is rejected because `Number.isSafeInteger("2")` is `false` -
no coercion. That matters for the admin form, which converts with
`Number(String(value))` (`actions.ts:27-29`) before calling the command. The
`" a"` line passes Phase 1 and would fail later with `NOT_FOUND` - still no
write. `MAX_SAFE_INTEGER` passes the refund pre-guards; the balance check
inside the transaction is what stops it.

## Exercise 3

```js
test("the rounding remainder lands on the LAST line", () => {
  assert.deepEqual(apportionAmount(100, [1, 1, 1]), [33, 33, 34]);
});

test("apportioned parts always sum to the total", () => {
  for (let total = 1; total <= 500; total += 7) {
    const parts = apportionAmount(total, [3, 5, 11, 2]);
    assert.equal(parts.reduce((a, b) => a + b, 0), total);
  }
});

test("discounts never exceed the amount and are whole minor units", () => {
  assert.equal(calculateDiscount(999, "PERCENTAGE", 15), 150); // Math.round(149.85)
  assert.equal(calculateDiscount(500, "FIXED", 800), 500);
});
```

## Exercise 4

```js
test("no actor is never allowed", () => {
  assert.equal(hasPermission(null, "manage_orders", "ch-a"), false);
  assert.throws(() => assertPermission(undefined, "manage_orders"), { code: "FORBIDDEN", status: 403 });
});

test("role decides the permission, channelAccess decides the channel", () => {
  assert.equal(hasPermission(user("CATALOG_MANAGER"), "manage_orders", "ch-a"), false);
  assert.equal(hasPermission(user("ORDER_MANAGER", ["ch-a"]), "manage_orders", "ch-a"), true);
  assert.equal(hasPermission(user("ORDER_MANAGER", ["ch-a"]), "manage_orders", "ch-b"), false);
});

test("an EMPTY channelAccess list means every channel", () => {
  assert.equal(hasPermission(user("CUSTOMER_SUPPORT", []), "manage_orders", "any-channel"), true);
});

test("INSTANCE_ADMIN ignores channelAccess entirely", () => {
  assert.equal(hasPermission(user("INSTANCE_ADMIN", ["ch-a"]), "manage_orders", "ch-b"), true);
});

test("an app actor uses its scopes, not a role", () => {
  const app = { kind: "app", id: "a1", name: "ERP", scopes: ["manage_apps"], channelAccess: [] };
  assert.equal(hasPermission(app, "manage_orders", "ch-a"), false);
  assert.equal(hasPermission(app, "manage_apps", "ch-a"), true);
});
```

The sentence: *an empty `channelAccess` means access to every channel*,
decided by `actor.channelAccess.length === 0 || ...` at `rbac.ts:74`.

## Exercise 5

(a) `refundOrderAction` (`actions.ts:110-119`) calls `refundOrder` with four
arguments; `actor` is the optional fifth (`orders.ts:528`). Inside the
transaction `assertPermission(undefined, "manage_orders", ...)`
(`orders.ts:549`) throws `FORBIDDEN` / 403 - exactly Exercise 4's first test.
The admin sees an error page; no refund happens.
(b) `fulfillOrderAction` (`actions.ts:121-130`) and `cancelOrderAction`
(`actions.ts:105-108`) omit the actor the same way, so all three order forms
fail.
(c) The key contains `Date.now()`, so two submits produce two different keys.
Once (a) is fixed, a double-click is two refunds: the idempotency machinery
only works if the *client* supplies the same key on retry.

## Exercise 6

```ts
test("rejects foreign lines, over-quantity and empty warehouses without writes", async () => {
  const actor = await getAdminActor();
  const ready = await createReadyCheckout(1);
  const order = await completeCheckout(ready.checkoutToken, `complete:${ready.checkoutToken}`);
  const other = await createReadyCheckout(1);
  const otherOrder = await completeCheckout(other.checkoutToken, `complete:${other.checkoutToken}`);
  const warehouse = await prisma.warehouse.findFirstOrThrow({ where: { slug: "la-fc" } });
  const empty = await prisma.warehouse.create({
    data: { slug: "empty-wh", name: "Empty", street1: "1 A St", city: "Reno", postalCode: "89501", countryCode: "US" },
  });
  const snapshot = async () => JSON.parse(JSON.stringify(await prisma.order.findUniqueOrThrow({
    where: { id: order.id },
    include: { lines: true, stockReservations: { include: { stock: true } }, fulfillments: true },
  })));
  const before = await snapshot();

  await expect(createFulfillment(order.id, warehouse.id, [{ orderLineId: otherOrder.lines[0].id, quantity: 1 }], actor))
    .rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });
  await expect(createFulfillment(order.id, warehouse.id, [{ orderLineId: order.lines[0].id, quantity: 2 }], actor))
    .rejects.toMatchObject({ code: "INVALID_INPUT", status: 400 });
  await expect(createFulfillment(order.id, empty.id, [{ orderLineId: order.lines[0].id, quantity: 1 }], actor))
    .rejects.toMatchObject({ code: "INSUFFICIENT_STOCK", status: 409 });

  expect(await snapshot()).toEqual(before);
});
```

Why no `Fulfillment` row: every check is in the loop at `orders.ts:302-321`,
which finishes before the first write at `orders.ts:323`; and even if a later
step threw, the interactive transaction would roll back. The
`JSON.parse(JSON.stringify(...))` is not decoration - comparing two
references to one object always passes.

## Exercise 7

```ts
test("refund ledger updates payment and paymentStatus, not order.status", async () => {
  const actor = await getAdminActor();
  const ready = await createReadyCheckout(1);
  const order = await completeCheckout(ready.checkoutToken, `complete:${ready.checkoutToken}`);
  const payment = order.payments[0];
  await prisma.payment.update({ where: { id: payment.id }, data: { amountCaptured: 100, status: "CAPTURED" } });

  await refundOrder(order.id, 40, "first", "ledger-40", actor);
  await refundOrder(order.id, 60, "second", "ledger-60", actor);

  const finalPayment = await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
  const finalOrder = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { refunds: true } });
  expect(finalPayment.amountCaptured).toBe(0);
  expect(finalPayment.status).toBe("REFUNDED");
  expect(finalOrder.paymentStatus).toBe("REFUNDED");
  expect(finalOrder.status).toBe("UNFULFILLED"); // OrderStatus has no REFUNDED
  expect(finalOrder.refunds).toHaveLength(2);
});
```

## Exercise 8

```ts
test("a capture or authorize key cannot be reused for a refund", async () => {
  const actor = await getAdminActor();
  const ready = await createReadyCheckout(1);
  const order = await completeCheckout(ready.checkoutToken, `complete:${ready.checkoutToken}`);
  await prisma.payment.update({ where: { id: order.payments[0].id }, data: { amountCaptured: 100 } });

  for (const key of [`complete:${ready.checkoutToken}:capture`, `payment:${ready.checkoutToken}`]) {
    await expect(refundOrder(order.id, 40, null, key, actor))
      .rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT", status: 409 });
  }
  expect(await prisma.refund.count({ where: { orderId: order.id } })).toBe(0);
});
```

Same payment, so `paymentId` matches; the conflict comes from `kind`
(`CAPTURE` / `AUTHORIZE` vs `REFUND`) at `orders.ts:558`.

## Exercise 9

```ts
test("replays the refund that emptied the payment", async () => {
  const actor = await getAdminActor();
  const ready = await createReadyCheckout(1);
  const order = await completeCheckout(ready.checkoutToken, `complete:${ready.checkoutToken}`);
  const payment = order.payments[0];
  await prisma.payment.update({ where: { id: payment.id }, data: { amountCaptured: 100, status: "CAPTURED" } });

  await refundOrder(order.id, 100, "full", "full", actor);
  const state = async () => JSON.parse(JSON.stringify({
    payment: await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } }),
    refunds: await prisma.refund.count({ where: { orderId: order.id } }),
    transactions: await prisma.paymentTransaction.count({ where: { paymentId: payment.id } }),
  }));
  const before = await state();

  await expect(refundOrder(order.id, 100, "full", "full", actor)).resolves.toBeTruthy();
  expect(await state()).toEqual(before);
  expect(before.payment.amountCaptured).toBe(0);
});
```

With the checks swapped, the retry hits `payment.amountCaptured <= 0` first
and rejects with `INVALID_REFUND` - the caller who succeeded is told they
failed.

## Exercise 10 - one acceptable shape

```ts
// actions.ts (sketch)
async function requireAdmin() {
  const actor = await getSessionActor();
  if (!actor) throw new AppError("Authentication required.", "UNAUTHORIZED", 401);
  return actor;
}

export async function refundOrderAction(formData: FormData) {
  const actor = await requireAdmin();
  await refundOrder(
    String(formData.get("orderId")),
    toNumber(formData.get("amount")),
    toOptionalString(formData.get("reason")),
    String(formData.get("idempotencyKey")),   // hidden input rendered with the form
    actor,
  );
  revalidatePath("/admin/orders");
}
```

The permission decision stays inside the command; the action's job is only to
*identify* the caller. A blank `idempotencyKey` is already rejected by
`orders.ts:532-534`.

# Part 2 - Senior review of the current code

Ordered by severity. Each item is verifiable at the cited lines.

1. **All admin order actions fail closed - and the rest fail open.**
   `actions.ts:105-130` call `cancelOrder`, `refundOrder` and
   `createFulfillment` with no actor, so they always throw `FORBIDDEN`.
   Meanwhile the catalog actions (`saveChannelAction` at `actions.ts:31`, etc.)
   call functions such as `upsertChannel` (`catalog.ts:10`) that take no actor
   and check no permission. The only guard is the layout redirect at
   `layout.tsx:18-21`, which protects page rendering, not a directly invoked
   server action. Both halves need the same fix: resolve the session in every
   action.
2. **Admin refund keys defeat idempotency.** `actions.ts:115` builds
   `` `refund:${orderId}:${Date.now()}` ``. Every submit is a new key.
3. **First-use key race.** `createPaymentTransaction` does `findUnique` then
   `create` (`webhooks.ts:68-94`). Two concurrent first uses can both miss.
   `idempotencyKey String @unique` (`schema.prisma:643`) means the loser gets
   an error - a unique-constraint violation (Prisma `P2002`) or, on SQLite, a
   lock/busy error - rather than a duplicate row. Data stays correct, but the
   caller sees a failure instead of a replay. The usual fix is to let the
   constraint decide, catch `P2002`, re-read the winner and run the same
   identity comparison. On most databases a failed statement poisons the
   enclosing transaction, so the re-read and the identity check typically
   happen in a fresh transaction and the command is retried as a whole. In
   this SQLite build, writes are serialized by the database lock, which makes
   the race much narrower in a single process; it does not remove it across
   processes.
4. **Order numbers from `count()`.** `nextOrderNumber` (`orders.ts:22-25`)
   returns `ORD-` + `count + 1`. Two concurrent checkouts can compute the same
   number (`number` is `@unique`, `schema.prisma:526`, so one fails), and any
   deleted order makes the next number collide with an existing one. A
   sequence table or a database-generated value is the standard answer.
5. **Webhook signature compare is not constant-time.**
   `verifyWebhookSignature` uses `expected === signature` (`webhooks.ts:186-189`).
   Use `crypto.timingSafeEqual` on equal-length buffers.
6. **Webhook delivery has no claim and no cap.**
   `processPendingWebhookDeliveries` selects up to 20 due rows
   (`webhooks.ts:103-124`) without marking them in-flight, so two workers send
   the same delivery twice; failed rows get
   `nextRetryAt = now + 2 ** attemptCount minutes` (`webhooks.ts:152`, `171`)
   forever. Receivers must therefore be idempotent, and there should be a
   dead-letter state after N attempts.
7. **`listOrders` ignores channel scope.** The `orders` query checks only
   `read_dashboard` with no channel (`schema.ts:475-476`), and `listOrders`
   (`orders.ts:661-684`) has no `where`. A channel-restricted user can list
   every channel's orders, customers and payments.
8. **"The" payment is the first one.** `refundOrder` uses `order.payments[0]`
   (`orders.ts:551`) from an `include` with no `orderBy`. Today each checkout
   has one dummy payment, so this holds; with a second gateway it becomes
   arbitrary.
9. **A now-dead branch.** After the explicit replay lookup at
   `orders.ts:556-568`, the `if (!recorded.created)` branch at
   `orders.ts:586-594` cannot be reached inside one transaction. It is
   harmless, but a reader may think there are two replay paths.
10. **Rate limiting trusts the client.** The checkout resolvers key their
    limit on `x-forwarded-for` (`schema.ts:586-587`), which a client can set,
    and the store is an in-process `Map` (`rate-limit.ts:12`), so limits reset
    per server instance.

## What a good exercise answer demonstrates

- Negative cases go through the **public command**, not a copy of it. (The
  harnesses in 04/05 load the real source text, which is why they count.)
- Snapshots are serialized before comparison.
- The error **code and status** are asserted, not just "it threw": 400, 404,
  409 and 403 mean different things to a client's retry policy.
- Replay tests compare row counts, not only the response body.
- Untested concurrency is named as untested.
