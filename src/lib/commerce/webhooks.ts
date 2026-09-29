import { createHmac } from "node:crypto";

import { PaymentStatus, PaymentTransactionKind, Prisma, WebhookDeliveryStatus } from "@prisma/client";

import { AppError } from "@/lib/errors";
import { parseJson, toJson } from "@/lib/json";
import { prisma } from "@/lib/prisma";

type Tx = Prisma.TransactionClient;

export async function enqueueWebhookEvent(tx: Tx, eventType: string, payload: unknown, channelId?: string | null) {
  const apps = await tx.app.findMany({
    where: {
      isActive: true,
      webhooks: {
        some: {
          isActive: true,
          eventType,
        },
      },
    },
    include: {
      webhooks: {
        where: {
          eventType,
          isActive: true,
        },
      },
    },
  });

  const serializedPayload = JSON.stringify(payload);

  for (const app of apps) {
    const channelAccess = parseJson<string[]>(app.channelScope, []);
    if (channelId && channelAccess.length > 0 && !channelAccess.includes(channelId)) {
      continue;
    }

    for (const webhook of app.webhooks) {
      const signature = createHmac("sha256", webhook.secret).update(serializedPayload).digest("hex");

      await tx.webhookDelivery.create({
        data: {
          webhookId: webhook.id,
          eventType,
          payload: serializedPayload,
          signature,
          status: WebhookDeliveryStatus.PENDING,
        },
      });
    }
  }
}

export async function createPaymentTransaction(
  tx: Tx,
  input: {
    paymentId: string;
    kind: PaymentTransactionKind;
    amount: number;
    status: PaymentStatus;
    idempotencyKey: string;
    externalReference?: string | null;
    payload?: unknown;
  },
) {
  const existing = await tx.paymentTransaction.findUnique({
    where: {
      idempotencyKey: input.idempotencyKey,
    },
  });

  if (existing) {
    if (existing.paymentId !== input.paymentId || existing.kind !== input.kind || existing.amount !== input.amount) {
      throw new AppError("Idempotency key is bound to a different payment transaction.", "IDEMPOTENCY_CONFLICT", 409);
    }
    return {
      transaction: existing,
      created: false,
    };
  }

  const transaction = await tx.paymentTransaction.create({
    data: {
      paymentId: input.paymentId,
      kind: input.kind,
      amount: input.amount,
      status: input.status,
      idempotencyKey: input.idempotencyKey,
      externalReference: input.externalReference,
      payload: toJson(input.payload ?? {}),
    },
  });

  return {
    transaction,
    created: true,
  };
}

export async function processPendingWebhookDeliveries(fetchImpl: typeof fetch = fetch) {
  const deliveries = await prisma.webhookDelivery.findMany({
    where: {
      OR: [
        {
          status: WebhookDeliveryStatus.PENDING,
        },
        {
          status: WebhookDeliveryStatus.FAILED,
          nextRetryAt: {
            lte: new Date(),
          },
        },
      ],
    },
    include: {
      webhook: true,
    },
    orderBy: {
      createdAt: "asc",
    },
    take: 20,
  });

  const results = [];

  for (const delivery of deliveries) {
    try {
      const response = await fetchImpl(delivery.webhook.targetUrl, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-webhook-signature": delivery.signature,
          "x-webhook-event": delivery.eventType,
        },
        body: delivery.payload,
      });

      const responseText = await response.text();

      await prisma.webhookDelivery.update({
        where: { id: delivery.id },
        data: {
          status: response.ok ? WebhookDeliveryStatus.SUCCEEDED : WebhookDeliveryStatus.FAILED,
          attemptCount: {
            increment: 1,
          },
          responseStatus: response.status,
          responseBody: responseText,
          lastAttemptAt: new Date(),
          nextRetryAt: response.ok ? null : new Date(Date.now() + 2 ** delivery.attemptCount * 60_000),
        },
      });

      results.push({
        id: delivery.id,
        ok: response.ok,
        status: response.status,
      });
    } catch (error) {
      await prisma.webhookDelivery.update({
        where: { id: delivery.id },
        data: {
          status: WebhookDeliveryStatus.FAILED,
          attemptCount: {
            increment: 1,
          },
          responseBody: error instanceof Error ? error.message : "Unknown error",
          lastAttemptAt: new Date(),
          nextRetryAt: new Date(Date.now() + 2 ** delivery.attemptCount * 60_000),
        },
      });

      results.push({
        id: delivery.id,
        ok: false,
        status: 0,
      });
    }
  }

  return results;
}

export function verifyWebhookSignature(payload: string, secret: string, signature: string) {
  const expected = createHmac("sha256", secret).update(payload).digest("hex");
  return expected === signature;
}

export async function getPendingWebhookCount() {
  return prisma.webhookDelivery.count({
    where: {
      status: {
        in: [WebhookDeliveryStatus.PENDING, WebhookDeliveryStatus.FAILED],
      },
    },
  });
}

export function assertWebhookResult(ok: boolean, message: string) {
  if (!ok) {
    throw new AppError(message, "WEBHOOK_FAILED", 502);
  }
}
