import { execSync } from "node:child_process";

import { beforeEach, describe, expect, test } from "vitest";

import {
  completeCheckout,
  createAppRegistration,
  createCheckout,
  createDummyPayment,
  createFulfillment,
  createWebhookRegistration,
  getAvailableShippingMethods,
  processPendingWebhookDeliveries,
  setCheckoutAddresses,
  setCheckoutLine,
  verifyWebhookSignature,
} from "@/lib/commerce";
import { AppError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";

function resetDatabase() {
  execSync("npm run db:push", { stdio: "pipe", cwd: process.cwd() });
  execSync("npm run db:seed", { stdio: "pipe", cwd: process.cwd() });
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

beforeEach(async () => {
  await prisma.$disconnect();
  resetDatabase();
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
    ).rejects.toMatchObject<AppError>({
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
    ).rejects.toMatchObject<AppError>({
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
