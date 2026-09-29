import { execSync } from "node:child_process";
import { copyFileSync, rmSync } from "node:fs";
import path from "node:path";

import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

const testDatabase = vi.hoisted(() => {
  const tempRoot = (process.env.TEMP ?? process.env.TMP ?? "C:/Windows/Temp").replaceAll("\\", "/");
  const directory = `${tempRoot}/e13-commerce-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const originalUrl = process.env.DATABASE_URL;
  const url = `file:${directory}/commerce.db`;
  const baselineUrl = `file:${directory}/seed.db`;
  process.env.DATABASE_URL = url;
  return {
    directory,
    originalUrl,
    baselineUrl,
    url,
  };
});

import {
  completeCheckout,
  createAppRegistration,
  createCheckout,
  createDummyPayment,
  createFulfillment,
  createWebhookRegistration,
  getAvailableShippingMethods,
  processPendingWebhookDeliveries,
  refundOrder,
  setCheckoutAddresses,
  setCheckoutLine,
  verifyWebhookSignature,
} from "@/lib/commerce";
import { prisma } from "@/lib/prisma";

function resetDatabase() {
  if (process.env.DATABASE_URL !== testDatabase.url) {
    throw new Error("Commerce tests must use their temporary SQLite database.");
  }
  const env = { ...process.env, DATABASE_URL: testDatabase.url };
  execSync("npm run db:push", { stdio: "pipe", cwd: process.cwd(), env });
  execSync("npm run db:seed", { stdio: "pipe", cwd: process.cwd(), env });
}

function restoreSeededDatabase() {
  const databasePath = testDatabase.url.replace(/^file:/, "");
  const baselinePath = testDatabase.baselineUrl.replace(/^file:/, "");
  copyFileSync(baselinePath, databasePath);
  for (const suffix of ["-journal", "-wal", "-shm"]) {
    rmSync(`${databasePath}${suffix}`, { force: true });
  }
}

async function createReadyCheckout(quantity = 1) {
  const channel = await prisma.channel.findUniqueOrThrow({
    where: { slug: "north-america" },
  });
  const variant = await prisma.productVariant.findUniqueOrThrow({
    where: { sku: "NS-HOODIE-BLK-M" },
  });

  const checkout = await createCheckout({
    channelSlug: "north-america",
    email: `buyer+${Date.now()}@northstar.test`,
  });

  await setCheckoutLine(checkout.token, {
    variantId: variant.id,
    quantity,
  });

  await setCheckoutAddresses(
    checkout.token,
    {
      firstName: "Avery",
      lastName: "Stone",
      street1: "100 Main St",
      city: "Los Angeles",
      postalCode: "90001",
      countryCode: channel.defaultCountryCode,
    },
    {
      firstName: "Avery",
      lastName: "Stone",
      street1: "100 Main St",
      city: "Los Angeles",
      postalCode: "90001",
      countryCode: channel.defaultCountryCode,
    },
  );

  const methods = await getAvailableShippingMethods(checkout.token);
  await prisma.checkout.update({
    where: { token: checkout.token },
    data: {
      shippingMethodId: methods[0]?.id ?? null,
    },
  });

  await createDummyPayment(checkout.token, `payment:${checkout.token}`);

  return {
    checkoutToken: checkout.token,
    variantId: variant.id,
  };
}

async function getAdminActor() {
  const user = await prisma.user.findUniqueOrThrow({
    where: {
      email: "admin@northstar.test",
    },
  });

  return {
    kind: "user" as const,
    id: user.id,
    email: user.email,
    role: user.role,
    channelAccess: [],
  };
}

beforeAll(async () => {
  await prisma.$disconnect();
  resetDatabase();
  copyFileSync(testDatabase.url.replace(/^file:/, ""), testDatabase.baselineUrl.replace(/^file:/, ""));
}, 600_000);

beforeEach(async () => {
  await prisma.$disconnect();
  restoreSeededDatabase();
});

afterAll(async () => {
  await prisma.$disconnect();
  const target = path.resolve(testDatabase.directory);
  const tempRoot = path.resolve(process.env.TEMP ?? process.env.TMP ?? "C:/Windows/Temp");
  if (!target.startsWith(`${tempRoot}${path.sep}`) || !path.basename(target).startsWith("e13-commerce-")) {
    throw new Error("Refusing to remove a database path outside the test temporary directory.");
  }
  rmSync(target, { recursive: true, force: true });
  if (testDatabase.originalUrl === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = testDatabase.originalUrl;
});

describe("commerce flows", () => {
  test("enforces channel-specific publication and pricing", async () => {
    const europe = await prisma.channel.create({
      data: {
        slug: "europe",
        name: "Europe",
        currencyCode: "EUR",
        defaultCountryCode: "DE",
      },
    });

    const checkout = await createCheckout({
      channelSlug: europe.slug,
      email: "europe@northstar.test",
    });
    const variant = await prisma.productVariant.findUniqueOrThrow({
      where: { sku: "NS-HOODIE-BLK-M" },
    });

    await expect(
      setCheckoutLine(checkout.token, {
        variantId: variant.id,
        quantity: 1,
      }),
    ).rejects.toMatchObject({
      code: "NOT_PURCHASABLE",
    });
  });

  test("prevents oversell by reserving stock during checkout", async () => {
    const variant = await prisma.productVariant.findUniqueOrThrow({
      where: { sku: "NS-HOODIE-BLK-M" },
    });

    const first = await createCheckout({
      channelSlug: "north-america",
      email: "one@northstar.test",
    });

    await setCheckoutLine(first.token, {
      variantId: variant.id,
      quantity: 40,
    });

    const stockAfterReservation = await prisma.stock.findFirstOrThrow({
      where: { variantId: variant.id },
    });

    expect(stockAfterReservation.reserved).toBe(40);

    const second = await createCheckout({
      channelSlug: "north-america",
      email: "two@northstar.test",
    });

    await expect(
      setCheckoutLine(second.token, {
        variantId: variant.id,
        quantity: 1,
      }),
    ).rejects.toMatchObject({
      code: "INSUFFICIENT_STOCK",
    });
  });

  test("completes checkout into an order safely", async () => {
    const ready = await createReadyCheckout(2);
    const order = await completeCheckout(ready.checkoutToken, `complete:${ready.checkoutToken}`);
    const checkout = await prisma.checkout.findUniqueOrThrow({
      where: { token: ready.checkoutToken },
    });

    expect(order.lines).toHaveLength(1);
    expect(order.status).toBe("UNFULFILLED");
    expect(checkout.status).toBe("COMPLETED");
  });

  test("keeps payment authorization idempotent", async () => {
    const checkout = await createCheckout({
      channelSlug: "north-america",
      email: "payments@northstar.test",
    });
    const variant = await prisma.productVariant.findUniqueOrThrow({
      where: { sku: "NS-HOODIE-BLK-M" },
    });

    await setCheckoutLine(checkout.token, {
      variantId: variant.id,
      quantity: 1,
    });

    const paymentA = await createDummyPayment(checkout.token, "same-key");
    const paymentB = await createDummyPayment(checkout.token, "same-key");
    const transactions = await prisma.paymentTransaction.findMany({
      where: {
        paymentId: paymentA.id,
      },
    });

    expect(paymentA.id).toBe(paymentB.id);
    expect(transactions.filter((item) => item.idempotencyKey === "same-key")).toHaveLength(1);
  });

  test("moves orders through partial and full fulfillment transitions", async () => {
    const ready = await createReadyCheckout(2);
    const order = await completeCheckout(ready.checkoutToken, `complete:${ready.checkoutToken}`);
    const warehouse = await prisma.warehouse.findFirstOrThrow();
    const actor = await getAdminActor();

    const partial = await createFulfillment(order.id, warehouse.id, [
      {
        orderLineId: order.lines[0].id,
        quantity: 1,
      },
    ], actor);

    expect(partial.status).toBe("PARTIALLY_FULFILLED");

    const full = await createFulfillment(order.id, warehouse.id, [
      {
        orderLineId: order.lines[0].id,
        quantity: 1,
      },
    ], actor);

    expect(full.status).toBe("FULFILLED");
  });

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

  test("rejects canceled fulfillment and invalid quantities before writes", async () => {
    const ready = await createReadyCheckout(1);
    const order = await completeCheckout(ready.checkoutToken, `complete:${ready.checkoutToken}`);
    const warehouse = await prisma.warehouse.findFirstOrThrow();
    const actor = await getAdminActor();
    await prisma.order.update({ where: { id: order.id }, data: { status: "CANCELED" } });

    await expect(createFulfillment(order.id, warehouse.id, [
      { orderLineId: order.lines[0].id, quantity: 1 },
    ], actor)).rejects.toMatchObject({ code: "INVALID_INPUT", status: 409 });
    await expect(createFulfillment(order.id, warehouse.id, [
      { orderLineId: order.lines[0].id, quantity: Number.NaN },
    ], actor)).rejects.toMatchObject({ code: "INVALID_INPUT", status: 400 });
  });

  test("uses the remaining captured balance for sequential refunds", async () => {
    const ready = await createReadyCheckout(1);
    const order = await completeCheckout(ready.checkoutToken, `complete:${ready.checkoutToken}`);
    const payment = order.payments[0];
    await prisma.payment.update({ where: { id: payment.id }, data: { amountCaptured: 100, status: "CAPTURED" } });
    const actor = await getAdminActor();

    await refundOrder(order.id, 40, "first", "refund-40", actor);
    const afterFirst = await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
    expect(afterFirst.amountCaptured).toBe(60);
    await refundOrder(order.id, 60, "second", "refund-60", actor);
    const afterSecond = await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
    expect(afterSecond.amountCaptured).toBe(0);
    expect(afterSecond.status).toBe("REFUNDED");
  });

  test("replays a refund key without writes and rejects mismatched reuse", async () => {
    const ready = await createReadyCheckout(1);
    const order = await completeCheckout(ready.checkoutToken, `complete:${ready.checkoutToken}`);
    const payment = order.payments[0];
    await prisma.payment.update({ where: { id: payment.id }, data: { amountCaptured: 100, status: "CAPTURED" } });
    const actor = await getAdminActor();

    await refundOrder(order.id, 40, "first", "same-refund", actor);
    const beforeReplay = JSON.parse(JSON.stringify({
      payment: await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } }),
      refunds: await prisma.refund.findMany({ where: { orderId: order.id } }),
      transactions: await prisma.paymentTransaction.findMany({ where: { paymentId: payment.id } }),
    }));
    await refundOrder(order.id, 40, "first", "same-refund", actor);
    const afterReplay = JSON.parse(JSON.stringify({
      payment: await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } }),
      refunds: await prisma.refund.findMany({ where: { orderId: order.id } }),
      transactions: await prisma.paymentTransaction.findMany({ where: { paymentId: payment.id } }),
    }));
    expect(afterReplay).toEqual(beforeReplay);
    await expect(refundOrder(order.id, 60, "wrong amount", "same-refund", actor)).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT", status: 409 });
    await expect(refundOrder(order.id, 40, "forbidden", "other-key", null)).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });
  });

  test("binds payment idempotency keys to payment and amount", async () => {
    const first = await createReadyCheckout(1);
    await createDummyPayment(first.checkoutToken, "bound-key");
    const second = await createReadyCheckout(1);
    await expect(createDummyPayment(second.checkoutToken, "bound-key")).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT", status: 409 });
  });

  test("retries failed webhooks and validates signatures", async () => {
    const registration = await createAppRegistration({
      name: "ERP Connector",
      identifier: "erp-connector",
      scopes: ["manage_apps"],
    });

    const webhook = await createWebhookRegistration({
      appId: registration.app.id,
      name: "Order Relay",
      eventType: "ORDER_CREATED",
      targetUrl: "https://example.test/webhooks/orders",
      secret: "topsecret",
    });

    const ready = await createReadyCheckout(1);
    await completeCheckout(ready.checkoutToken, `complete:${ready.checkoutToken}`);

    const firstAttempt = await processPendingWebhookDeliveries(async () => new Response("nope", { status: 500 }));
    expect(firstAttempt[0]?.ok).toBe(false);

    const delivery = await prisma.webhookDelivery.findFirstOrThrow({
      where: { webhookId: webhook.id },
    });

    expect(verifyWebhookSignature(delivery.payload, webhook.secret, delivery.signature)).toBe(true);

    await prisma.webhookDelivery.update({
      where: { id: delivery.id },
      data: {
        nextRetryAt: new Date(Date.now() - 1000),
      },
    });

    const secondAttempt = await processPendingWebhookDeliveries(async () => new Response("ok", { status: 200 }));
    expect(secondAttempt[0]?.ok).toBe(true);
  });
});
