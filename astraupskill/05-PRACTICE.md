# Practice

Work in the real `src/lib/commerce/commerce.test.ts` fixture. First create a ready checkout from the seeded North America channel, then locate its order and fulfillment lines with Prisma. Snapshot stock, reservation quantities, order status, audit count, and webhook count as separate serialized values. Call `createFulfillment` with the same line identifier twice and assert the promise rejects before any value changes. Repeat with an empty list, zero quantity, fractional quantity, an unknown line, a line from another order, a foreign warehouse, and a canceled order. Add positive partial and full fulfillment cases and assert returned status and remaining quantities. For refunds, use a captured payment with 100 minor units. Call the production refund command for 40, then 60, then retry the 60 key. Assert the final receipt identity equals the stored transaction and provider, save, audit, and event counters did not increase. Reuse the same key with another amount and operation kind and assert a conflict. Run `npm test -- --run src/lib/commerce/commerce.test.ts --reporter=dot` from the project root; it takes about seven minutes. Keep all setup under the generated temporary URL and never point `DATABASE_URL` at canonical `dev.db`. The exercise is complete only when assertions inspect production rows, not just a helper return value.

Add a test that creates a fulfillment request containing the same line twice and asserts the rejection leaves stock, reservation, order status, audit rows, and webhook intents unchanged. Add a valid partial fulfillment and then a valid completion, checking each returned state and remaining reservation.

For refunds, seed a captured payment with remaining balance 100. Refund 40, then 60, then replay the 60 key. Assert the final replay has the original receipt and no additional writes. Try the same key with another amount and with an authorization operation. Place all setup in the real commerce fixture and use the production commands. Do not copy the algorithm into a toy helper.

## A runnable skeleton

Add your exercises to `src/lib/commerce/commerce.test.ts`, inside the existing
`describe`, so they inherit the temporary database and the baseline restore.
This is the complete shape - imports, arrange, act, assert:

~~~ts
import { expect, test } from "vitest";
import { createFulfillment, refundOrder } from "@/lib/commerce";
import { prisma } from "@/lib/prisma";

test("EXERCISE 1: a duplicate fulfillment line changes nothing", async () => {
  // arrange: find the seeded order and one of its lines
  const order = await prisma.order.findFirstOrThrow({
    where: { status: "UNFULFILLED" },
    include: { lines: true, stockReservations: true, fulfillments: true },
  });
  const line = order.lines[0];
  const warehouseId = /* the warehouse holding this order's reservations */ "";

  // arrange: independent snapshots, serialized so they cannot alias live objects
  const before = JSON.stringify(
    await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
      include: { lines: true, stockReservations: true, fulfillments: true },
    }),
  );

  // act + assert: the command must reject
  await expect(
    createFulfillment(order.id, warehouseId, [
      { orderLineId: line.id, quantity: 1 },
      { orderLineId: line.id, quantity: 1 },
    ]),
  ).rejects.toThrow(/unique order line IDs/);

  // assert: and nothing moved
  const after = JSON.stringify(
    await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
      include: { lines: true, stockReservations: true, fulfillments: true },
    }),
  );
  expect(after).toEqual(before);
});
~~~

Fill in `warehouseId` yourself from the seeded reservations - finding it is
part of exercise 1. The `JSON.stringify` is not decoration: comparing two
references to the same Prisma object would compare an object with itself and
pass no matter what the command did.

## Exercises

1. **Duplicate line.** Complete the skeleton above.
2. **Shape guards.** Repeat for an empty list, `quantity: 0`, `quantity: 1.5`,
   `quantity: Number.MAX_SAFE_INTEGER + 1`, and a blank `orderLineId`. Predict
   the error code for each **before** running.
3. **Relation guards.** Now use a line id from a different order, and a
   warehouse that holds no reservation for this order. Predict which of these
   two fails with 404 and which with 409, and whether each one opened a
   transaction.
4. **Happy path.** Do a valid partial fulfillment, assert the returned status
   and the remaining line quantity, then complete the order and assert the
   status transition.
5. **Refund ledger.** Captured 100: refund 40 (expect balance 60), refund 60
   (expect 0 and status `REFUNDED`).
6. **Replay and conflict.** Retry the second refund key and assert the receipt
   is the stored one and no counter increased. Then reuse that key with amount
   40 and with an authorization kind, and assert `IDEMPOTENCY_CONFLICT`.
7. **Red-first lab.** Work through the three breakages in
   [04-TESTING-AND-DEBUGGING](04-TESTING-AND-DEBUGGING.md). Record the first
   failing assertion for each, and for the third explain why *nothing* fails.

Solutions with real code are in
[06-SOLUTIONS-AND-REVIEW](06-SOLUTIONS-AND-REVIEW.md). Never point
`DATABASE_URL` at the canonical `dev.db`.
