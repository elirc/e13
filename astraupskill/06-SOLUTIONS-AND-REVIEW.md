# Solutions and review

The solution uses the existing command boundary and independent snapshots. Before calling `createFulfillment`, serialize each affected stock row, reservation row, order status, audit list, and webhook list. After the expected rejection, compare each snapshot separately. This catches the common mistake of comparing two references to the same mutated object. For the refund ledger, query the payment after the 40 refund and assert remaining balance 60; query again after 60 and assert zero; then replay the same key and assert no new transaction or side effect. A mismatch test must use a valid key and a different amount, because malformed keys test input validation rather than identity binding. Reviewers should verify duplicate checks happen before the transaction, foreign allocation checks use the transaction's order and warehouse, and invalid fulfillment states cannot alter stock. They should inspect that replay lookup precedes the depleted-balance check and that shared authorization/capture keys bind payment, kind, and amount. The production test should import `@/lib/commerce`, use actual Prisma calls, and reset database state from the seeded baseline. Evidence wording must stay precise: SQLite integration proves local persistence and rollback paths exercised by these cases; fake fetch does not prove a provider; sequential tests do not prove cross-process races; and GraphQL listing authorization/channel filtering remains outside this increment.

A strong solution snapshots independent database values before the rejected duplicate command, invokes `createFulfillment`, and compares serialized rows after the call. It checks both that the promise rejects and that mutation counters and rows are unchanged. For the refund sequence, it reads the payment and transaction rows independently after each operation; two references to one mutable object are not evidence.

Review whether every negative case reaches the actual command boundary. Check that foreign order lines and warehouses fail before writes, canceled orders remain unchanged, and empty or unsafe quantities do not open a transaction. For replay, verify provider and audit counters rather than only the response body. Mark untested concurrency explicitly.

## What an independent snapshot looks like

The "two references to one mutable object" mistake is avoided by serializing before and after, then comparing the serialized values. From `src/lib/commerce/commerce.test.ts:277-297`:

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

    const after = JSON.parse(JSON.stringify(await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
      include: { lines: true, stockReservations: { include: { stock: true } }, fulfillments: true },
    })));
    expect(after).toEqual(before);
  });
```

## Exercise 1 and 2: the shape guards, with assertions

~~~ts
await expect(createFulfillment(order.id, warehouseId, [])).rejects.toThrow(/At least one fulfillment line/);
await expect(createFulfillment(order.id, warehouseId, [{ orderLineId: line.id, quantity: 0 }]))
  .rejects.toThrow(/positive safe integer/);
await expect(createFulfillment(order.id, warehouseId, [{ orderLineId: line.id, quantity: 1.5 }]))
  .rejects.toThrow(/positive safe integer/);
await expect(createFulfillment(order.id, warehouseId, [{ orderLineId: "  ", quantity: 1 }]))
  .rejects.toThrow(/unique order line IDs/);
~~~

All four are `INVALID_INPUT` with HTTP 400, and all four are decided in Phase 1
- no transaction is opened, so the "nothing changed" assertion is guaranteed
rather than lucky. `Number.MAX_SAFE_INTEGER + 1` fails `Number.isSafeInteger`
for the same reason `1.5` does: the value could not survive the round trip to
an integer column.

## Exercise 3: the relation guards

~~~ts
// a line belonging to another order: the map lookup misses
await expect(createFulfillment(order.id, warehouseId, [{ orderLineId: otherOrderLine.id, quantity: 1 }]))
  .rejects.toThrow(/Order line not found/);          // NOT_FOUND, 404

// a warehouse with no reservation for this variant
await expect(createFulfillment(order.id, emptyWarehouseId, [{ orderLineId: line.id, quantity: 1 }]))
  .rejects.toThrow(/Not enough allocated stock/);    // INSUFFICIENT_STOCK, 409
~~~

Both of these **do** open a transaction, because both need reads. They are
still safe: the transaction rolls back on the thrown error, so no partial
write survives. The difference between "no transaction was opened" and "the
transaction rolled back" matters when you are reasoning about side effects
that are *not* transactional - an HTTP call to a provider, for instance, must
never sit between the two.

## Exercise 5 and 6: the refund ledger and the replay

~~~ts
const first = await refundOrder(order.id, 40, "damaged", "k1");
const afterFirst = await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
expect(afterFirst.amountCaptured).toBe(60);

const second = await refundOrder(order.id, 60, "returned", "k2");
const afterSecond = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
expect(afterSecond.status).toBe("REFUNDED");

// replay: same key, same identity -> stored receipt, no new rows
const transactionsBefore = await prisma.paymentTransaction.count();
const replay = await refundOrder(order.id, 60, "returned", "k2");
expect(await prisma.paymentTransaction.count()).toBe(transactionsBefore);
expect(replay.refunds.length).toBe(second.refunds.length);

// same key, different amount -> conflict, even though the balance is now 0
await expect(refundOrder(order.id, 40, "returned", "k2"))
  .rejects.toThrow(/bound to a different payment transaction/);
~~~

The last assertion is the one that proves *identity* binding rather than mere
key-uniqueness: the balance is zero, so a naive implementation would answer
"invalid amount" (400) and hide the real problem, which is that a key was
reused for a different operation (409).

## Review: what a good answer demonstrates

- The negative assertions go through the **public command**, not a copied
  helper. A test of a re-implementation proves nothing about the app.
- Snapshots are serialized and independent. Two references to one Prisma
  object are the same object; comparing them always passes.
- The error *code* is asserted, not just that something threw. `400` and `409`
  mean different things to a client and a retry policy.
- Replay assertions check counters (transactions, audit rows, webhook
  deliveries), not only the response body. A synthetic success has the right
  body and the wrong row count.

## Still open: a real concurrency answer

Inside `createPaymentTransaction` the sequence is `findUnique` on
`idempotencyKey`, then `create`. Within one transaction that is fine for a
single process, but it is a TOCTOU: two processes can both miss the row and
both try to create it.

The database already has the right constraint -
`idempotencyKey String @unique` at `prisma/schema.prisma:643` - so the
production pattern is to let the constraint decide and handle the loser:

~~~ts
try {
  return { transaction: await tx.paymentTransaction.create({ data }), created: true };
} catch (error) {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    // someone else won the race; re-read and validate identity as usual
    const existing = await prisma.paymentTransaction.findUniqueOrThrow({ where: { idempotencyKey: data.idempotencyKey } });
    if (existing.paymentId !== data.paymentId || existing.kind !== data.kind || existing.amount !== data.amount) {
      throw new AppError("Idempotency key is bound to a different payment transaction.", "IDEMPOTENCY_CONFLICT", 409);
    }
    return { transaction: existing, created: false };
  }
  throw error;
}
~~~

One caveat a junior will meet the first time they try this: on most databases a
constraint violation aborts the *enclosing transaction*, so the recovery read
has to happen on a fresh connection (note the `prisma`, not `tx`, above) and
the surrounding command usually has to be retried as a whole. The code shipped
in this project is **single-process safe only**, and this course does not claim
otherwise.
