# Code reading drill

Six drills that mimic a live screen-share round. Ten minutes each, answers closed.

## Drill 1: explain this function

`src/lib/commerce/orders.ts:261-275`

```ts
export async function createFulfillment(orderId: string, warehouseId: string, lines: FulfillmentLineInput[], actor?: Actor | null) {
  if (!Array.isArray(lines) || lines.length === 0) {
    throw new AppError("At least one fulfillment line is required.", "INVALID_INPUT", 400);
  }

  const seenLineIds = new Set<string>();
  for (const line of lines) {
    if (!line || typeof line.orderLineId !== "string" || line.orderLineId.trim().length === 0 || seenLineIds.has(line.orderLineId)) {
      throw new AppError("Fulfillment lines must contain unique order line IDs.", "INVALID_INPUT", 400);
    }
    if (!Number.isSafeInteger(line.quantity) || line.quantity <= 0) {
      throw new AppError("Fulfillment quantity must be a positive safe integer.", "INVALID_INPUT", 400);
    }
    seenLineIds.add(line.orderLineId);
  }
```

Talk through what each condition rules out, and why this block is where it is.

<details>
<summary>Answer</summary>

Four families of bad input, none of which requires a database read.

- `!Array.isArray(lines) || lines.length === 0` rejects a non-array and an empty request. GraphQL's `[FulfillmentLineInput!]!` already guarantees an array from the HTTP caller, but the function is also called directly by the test suite and by any future caller, so it does not assume the schema ran.
- `!line` rejects a null or undefined entry. Without it the next property access would throw a `TypeError`, which would surface as a 500 rather than a 400.
- `typeof line.orderLineId !== "string" || line.orderLineId.trim().length === 0` rejects a missing or blank id, so a lookup is never attempted with an id that cannot match.
- `seenLineIds.has(line.orderLineId)` is the cross-entry check. It is the one that cannot be expressed per entry, and it is the reason this loop exists at all rather than a per-line check further down.
- `!Number.isSafeInteger(line.quantity) || line.quantity <= 0` rejects `0`, negatives, `1.5` and anything past `Number.MAX_SAFE_INTEGER`. A negative quantity would otherwise *increment* stock through the decrement path.

Placement: the whole block sits before `prisma.$transaction` is called at `src/lib/commerce/orders.ts:277`. The rule is that a check needing no row read belongs outside, so a malformed request never opens a transaction; checks that read rows go inside, on the `tx` client, so the decision and the write share one snapshot.
</details>

## Drill 2: spot the bug

The following is a **mutated** copy of the refund guard. The real code is at `src/lib/commerce/orders.ts:556-572`. Find the defect.

```ts
    if (payment.amountCaptured <= 0 || amount > payment.amountCaptured) {
      throw new AppError("Refund amount is invalid.", "INVALID_REFUND", 400);
    }

    const existingTransaction = await tx.paymentTransaction.findUnique({ where: { idempotencyKey } });
    if (existingTransaction) {
      if (existingTransaction.paymentId !== payment.id || existingTransaction.kind !== PaymentTransactionKind.REFUND || existingTransaction.amount !== amount) {
        throw new AppError("Idempotency key is bound to a different payment transaction.", "IDEMPOTENCY_CONFLICT", 409);
      }
      return tx.order.findUniqueOrThrow({
        where: { id: orderId },
        include: {
          refunds: true,
          payments: true,
        },
      });
    }
```

<details>
<summary>Answer</summary>

The mutation is the **order of the two blocks**: the balance guard has been moved ahead of the idempotency replay check. In the real file the replay check comes first (line 556) and the balance guard second (line 570).

Why it matters: a replay must be answered from the stored transaction, not re-evaluated against current state. Take a payment with 100 captured and a full refund of 100 using key `k`. The first call succeeds and drives `amountCaptured` to 0. The client's retry arrives with the same key and amount. Under the mutated order, `payment.amountCaptured <= 0` is now true, so the retry gets `INVALID_REFUND` with status 400 instead of the stored receipt. The client, which cannot tell a rejected duplicate from a rejected original, may now believe the refund never happened.

Partial refunds hide the bug: replaying "40" while 60 remains still passes the balance guard, so a suite that only tests partial replays would stay green. The real suite's replay case at `src/lib/commerce/commerce.test.ts:330-352` uses 40 of 100, so it would **not** catch this mutation. Adding a full-balance replay case is the fix to the test.
</details>

## Drill 3: predict the status code

For each call, name the code, the HTTP status and whether a transaction was opened. Assume an order with one line of quantity 2, nothing fulfilled, one warehouse holding a reservation of 2, and an admin actor.

1. `createFulfillment(order.id, warehouse.id, [], actor)`
2. `createFulfillment(order.id, warehouse.id, [{ orderLineId: line.id, quantity: 1.5 }], actor)`
3. `createFulfillment(order.id, warehouse.id, [{ orderLineId: line.id, quantity: 1 }, { orderLineId: line.id, quantity: 1 }], actor)`
4. `createFulfillment(order.id, warehouse.id, [{ orderLineId: "some-other-orders-line", quantity: 1 }], actor)`
5. `createFulfillment(order.id, otherEmptyWarehouse.id, [{ orderLineId: line.id, quantity: 1 }], actor)`
6. `createFulfillment(order.id, warehouse.id, [{ orderLineId: line.id, quantity: 1 }], null)`

<details>
<summary>Answers</summary>

1. `INVALID_INPUT`, 400, no transaction. `src/lib/commerce/orders.ts:262-264`.
2. `INVALID_INPUT`, 400, no transaction. `Number.isSafeInteger(1.5)` is false, `src/lib/commerce/orders.ts:271-273`.
3. `INVALID_INPUT`, 400, no transaction, and the message is the uniqueness one, not the quantity one, because `seenLineIds.has(...)` is evaluated in the same condition at `src/lib/commerce/orders.ts:268`. This is the defect that was fixed; before the fix it returned success and consumed 2 units of stock for a 1-unit request.
4. `NOT_FOUND`, 404, **transaction opened**. The id is well-formed so the shape guards pass; the failure is `orderLineMap.get(...)` returning undefined at `src/lib/commerce/orders.ts:304-306`. The transaction rolls back, so nothing is written.
5. `INSUFFICIENT_STOCK`, 409, transaction opened. The reservation filter matches nothing for that warehouse, `allocated` sums to 0, and 0 is less than 1 (`src/lib/commerce/orders.ts:313-320`).
6. `FORBIDDEN`, 403, transaction opened. `assertPermission` is called after the order load because the channel id is needed, and a null actor fails `hasPermission` immediately at `src/lib/rbac.ts:55-57`.

The pattern worth stating out loud: 400s never open a transaction, 403/404/409s do. That is not an accident, it is the outside/inside rule.
</details>

## Drill 4: explain this test

`src/lib/commerce/commerce.test.ts:277-297`

```ts
  test("rejects duplicate fulfillment lines without changing order or stock", async () => {
    const ready = await createReadyCheckout(2);
    const order = await completeCheckout(ready.checkoutToken, `complete:${ready.checkoutToken}`);
    const warehouse = await prisma.warehouse.findFirstOrThrow();
    const actor = await getAdminActor();
    const before = JSON.parse(JSON.stringify(await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
      include: { lines: true, stockReservations: { include: { stock: true } }, fulfillments: true },
    })));

    await expect(createFulfillment(order.id, warehouse.id, [
      { orderLineId: order.lines[0].id, quantity: 1 },
      { orderLineId: order.lines[0].id, quantity: 1 },
    ], actor)).rejects.toMatchObject({ code: "INVALID_INPUT" });
```

What is the `JSON.parse(JSON.stringify(...))` doing, and what would a weaker version of this test miss?

<details>
<summary>Answer</summary>

The round trip through JSON does two jobs. It deep-clones, so `before` is detached from any Prisma object that might be re-hydrated later, and it normalises `Date` objects and Prisma `Decimal`-like values into plain strings so that the eventual `expect(after).toEqual(before)` at line 296 compares values, not object identity or class.

A weaker test would be `await expect(...).rejects.toThrow()`. That proves an error was raised and nothing else. It would pass even if the command had already decremented one stock row before throwing on the second entry, which is exactly the failure mode you care about in a command that mutates inventory. The snapshot version asserts the absence of side effects across three related tables, which is the real contract: a rejected command leaves the system byte-identical.

Note also `createReadyCheckout(2)`: the line has quantity 2, so the two entries of quantity 1 would each pass the remaining-quantity check even without the duplicate guard. The fixture is chosen so the *old* code would have succeeded, which is what makes this a regression test rather than a tautology.
</details>

## Drill 5: review this diff

A colleague proposes this change to speed up fulfillment. Find the defects.

```diff
--- a/src/lib/commerce/orders.ts
+++ b/src/lib/commerce/orders.ts
@@
 export async function createFulfillment(orderId: string, warehouseId: string, lines: FulfillmentLineInput[], actor?: Actor | null) {
   if (!Array.isArray(lines) || lines.length === 0) {
     throw new AppError("At least one fulfillment line is required.", "INVALID_INPUT", 400);
   }
 
-  const seenLineIds = new Set<string>();
-  for (const line of lines) {
-    if (!line || typeof line.orderLineId !== "string" || line.orderLineId.trim().length === 0 || seenLineIds.has(line.orderLineId)) {
-      throw new AppError("Fulfillment lines must contain unique order line IDs.", "INVALID_INPUT", 400);
-    }
-    if (!Number.isSafeInteger(line.quantity) || line.quantity <= 0) {
-      throw new AppError("Fulfillment quantity must be a positive safe integer.", "INVALID_INPUT", 400);
-    }
-    seenLineIds.add(line.orderLineId);
-  }
+  const merged = new Map<string, number>();
+  for (const line of lines) {
+    merged.set(line.orderLineId, (merged.get(line.orderLineId) ?? 0) + line.quantity);
+  }
+  lines = [...merged].map(([orderLineId, quantity]) => ({ orderLineId, quantity }));
 
-  const order = await prisma.order.findUnique({
+  const order = await prisma.order.findUnique({
     where: { id: orderId },
     include: { lines: true, stockReservations: { include: { stock: true } } },
   });
+  if (!order) {
+    throw new AppError("Order not found.", "NOT_FOUND", 404);
+  }
 
   return prisma.$transaction(async (tx) => {
```

<details>
<summary>Answer: three defects</summary>

**1. The shape guards are gone.** The merge loop replaces the validation loop but validates nothing. `line.quantity` may now be `1.5`, `0`, `-3` or a non-number, and `line.orderLineId` may be `undefined`, blank or a non-string. A negative quantity is the serious one: the write loop decrements stock by `Math.min(reservation.quantity, remaining)` where `remaining` starts at the requested quantity, so a negative request skips the drain loop entirely but still runs `orderLine.update` with `quantityFulfilled: { increment: line.quantity }` at `src/lib/commerce/orders.ts:393-400`, which would *decrease* the fulfilled counter with no matching stock movement. A `null` entry throws a `TypeError` inside `merged.set`, which is a 500 where the current code gives a 400.

**2. Merging silently changes the contract.** Two entries for one line no longer produce an error; they produce one entry with the summed quantity. The summed quantity is then checked against `remaining`, so stock is not over-consumed, but a client that double-submitted a form now gets a 200 and a shipment it did not intend. The existing test at `src/lib/commerce/commerce.test.ts:277` would fail, and the right response is to keep the rejection, not to update the test.

**3. The order read was moved outside the transaction.** The new `prisma.order.findUnique` runs on the base client before `prisma.$transaction` opens, so the rows that the permission check, the state check, the remaining-quantity check and the allocation check all consult are read outside the snapshot that the writes happen in. That is a textbook time-of-check-to-time-of-use window: the order can be canceled, or another fulfillment can consume the reservations, between the read and the decrement. The inner transaction body still refers to `order`, so this does not even fail to compile; it just quietly stops being correct. Note also that the duplicated `if (!order)` now shadows the one inside the transaction at `src/lib/commerce/orders.ts:290-292`, which remains dead but harmless.

Verdict: request changes. The performance claim is unquantified, and the transaction here is already short.
</details>

## Drill 6: predict the output

Given a payment with `amountCaptured: 100`, `status: "CAPTURED"`, and an admin actor, trace this sequence and state the result of each call plus the final `amountCaptured` and `status`.

```ts
await refundOrder(order.id, 40, "first", "same-refund", actor);
await refundOrder(order.id, 40, "first", "same-refund", actor);
await refundOrder(order.id, 60, "wrong amount", "same-refund", actor);
await refundOrder(order.id, 40, "forbidden", "other-key", null);
```

<details>
<summary>Answer</summary>

1. Succeeds. A `PaymentTransaction` with kind `REFUND`, amount 40 and key `same-refund` is created, a `Refund` row is written with status `SUCCEEDED`, and the payment becomes `amountCaptured: 60`, `status: PARTIALLY_REFUNDED` (`src/lib/commerce/orders.ts:606-615`).
2. Replay. The lookup at line 556 finds the transaction, all three identity fields match (same payment, kind `REFUND`, amount 40), so the early return at lines 561-567 hands back the order with its refunds and payments and writes nothing. Balance stays 60.
3. Throws `IDEMPOTENCY_CONFLICT` with status 409. The key exists but `existingTransaction.amount !== amount` (40 against 60), so line 558-559 fires. Note this happens *before* the balance guard, so the answer is a conflict, not a balance error, even though 60 would be a legal amount to refund right now.
4. Throws `FORBIDDEN` with status 403. `assertPermission` runs at the top of the transaction body with a null actor and `hasPermission` returns false at `src/lib/rbac.ts:55-57`. The new key is never even looked at.

Final state: `amountCaptured: 60`, `status: "PARTIALLY_REFUNDED"`, one `Refund` row, one `PaymentTransaction` of kind `REFUND`.

This is the sequence the real test runs at `src/lib/commerce/commerce.test.ts:337-351`, which additionally snapshots payment, refunds and transactions around call 2 and asserts deep equality, proving the replay wrote nothing.
</details>
