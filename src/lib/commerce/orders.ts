import {
  CheckoutStatus,
  FulfillmentStatus,
  OrderStatus,
  PaymentStatus,
  PaymentTransactionKind,
  Prisma,
  RefundStatus,
  StockMovementType,
} from "@prisma/client";

import { AppError } from "@/lib/errors";
import { toJson } from "@/lib/json";
import { prisma } from "@/lib/prisma";
import { assertPermission, type Actor } from "@/lib/rbac";
import { recalculateCheckoutInternal } from "@/lib/commerce/checkout";
import { type FulfillmentLineInput, summarizeAddress } from "@/lib/commerce/helpers";
import { createPaymentTransaction, enqueueWebhookEvent } from "@/lib/commerce/webhooks";

type Tx = Prisma.TransactionClient;

async function nextOrderNumber(tx: Tx) {
  const count = await tx.order.count();
  return `ORD-${String(count + 1).padStart(6, "0")}`;
}

export async function completeCheckout(checkoutToken: string, idempotencyKey: string) {
  return prisma.$transaction(async (tx) => {
    const checkout = await tx.checkout.findUnique({
      where: { token: checkoutToken },
      include: {
        lines: {
          include: {
            variant: {
              include: {
                product: true,
              },
            },
          },
        },
        shippingAddress: true,
        billingAddress: true,
        payments: true,
        reservations: {
          include: {
            stock: true,
          },
        },
      },
    });

    if (!checkout) {
      throw new AppError("Checkout not found.", "NOT_FOUND", 404);
    }

    if (checkout.status === CheckoutStatus.COMPLETED) {
      return tx.order.findUniqueOrThrow({
        where: {
          checkoutId: checkout.id,
        },
        include: {
          lines: true,
          fulfillments: true,
          payments: true,
        },
      });
    }

    const recalculated = await recalculateCheckoutInternal(tx, checkout.id);
    const requiresShipping = recalculated.lines.some((line) => line.variant.requiresShipping);

    if (recalculated.lines.length === 0) {
      throw new AppError("Checkout has no lines.", "INVALID_CHECKOUT", 409);
    }

    if (requiresShipping && (!recalculated.shippingAddress || !recalculated.shippingMethod)) {
      throw new AppError("Shipping address and method are required.", "INVALID_CHECKOUT", 409);
    }

    if (!recalculated.billingAddress) {
      throw new AppError("Billing address is required.", "INVALID_CHECKOUT", 409);
    }

    const payment = await tx.payment.findFirst({
      where: {
        checkoutId: checkout.id,
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    if (!payment || (payment.amountAuthorized < recalculated.totalAmount && payment.amountCaptured < recalculated.totalAmount)) {
      throw new AppError("A valid payment authorization is required before completing checkout.", "PAYMENT_REQUIRED", 409);
    }

    const order = await tx.order.create({
      data: {
        checkoutId: checkout.id,
        number: await nextOrderNumber(tx),
        channelId: checkout.channelId,
        customerId: checkout.customerId ?? undefined,
        email: checkout.email,
        status: OrderStatus.UNFULFILLED,
        paymentStatus: payment.amountCaptured >= recalculated.totalAmount ? PaymentStatus.CAPTURED : PaymentStatus.AUTHORIZED,
        currencyCode: checkout.currencyCode,
        shippingAddressSnapshot: summarizeAddress(recalculated.shippingAddress),
        billingAddressSnapshot: summarizeAddress(recalculated.billingAddress),
        shippingMethodName: recalculated.shippingMethod?.name ?? null,
        subtotalAmount: recalculated.subtotalAmount,
        discountAmount: recalculated.discountAmount,
        shippingAmount: recalculated.shippingAmount,
        taxAmount: recalculated.taxAmount,
        totalAmount: recalculated.totalAmount,
        lines: {
          create: recalculated.lines.map((line) => ({
            productId: line.variant.productId,
            variantId: line.variantId,
            productName: line.variant.product.name,
            variantName: line.variant.name,
            sku: line.variant.sku,
            quantity: line.quantity,
            unitPriceAmount: line.unitPriceAmount,
            lineTotalAmount: line.lineTotalAmount,
          })),
        },
      },
      include: {
        lines: true,
      },
    });

    for (const reservation of checkout.reservations) {
      await tx.stock.update({
        where: { id: reservation.stockId },
        data: {
          reserved: {
            decrement: reservation.quantity,
          },
          allocated: {
            increment: reservation.quantity,
          },
        },
      });

      await tx.stockReservation.update({
        where: { id: reservation.id },
        data: {
          checkoutId: null,
          orderId: order.id,
        },
      });

      await tx.stockMovement.create({
        data: {
          stockId: reservation.stockId,
          type: StockMovementType.ALLOCATE,
          quantityDelta: reservation.quantity,
          reference: order.number,
          note: "Allocated to order",
        },
      });
    }

    const capture = await createPaymentTransaction(tx, {
      paymentId: payment.id,
      kind: PaymentTransactionKind.CAPTURE,
      amount: recalculated.totalAmount,
      status: PaymentStatus.CAPTURED,
      idempotencyKey: `${idempotencyKey}:capture`,
      payload: {
        checkoutId: checkout.id,
      },
    });

    if (capture.created) {
      await tx.payment.update({
        where: { id: payment.id },
        data: {
          orderId: order.id,
          status: PaymentStatus.CAPTURED,
          amountCaptured: recalculated.totalAmount,
        },
      });
    } else {
      await tx.payment.update({
        where: { id: payment.id },
        data: {
          orderId: order.id,
        },
      });
    }

    if (checkout.voucherCode) {
      await tx.voucher.updateMany({
        where: {
          code: checkout.voucherCode,
          channelId: checkout.channelId,
        },
        data: {
          usedCount: {
            increment: 1,
          },
        },
      });
    }

    await tx.checkout.update({
      where: { id: checkout.id },
      data: {
        status: CheckoutStatus.COMPLETED,
        completedAt: new Date(),
      },
    });

    await tx.auditLog.create({
      data: {
        entityType: "order",
        entityId: order.id,
        action: "order.created",
        channelId: order.channelId,
        payload: toJson({
          checkoutId: checkout.id,
          totalAmount: order.totalAmount,
        }),
      },
    });

    await enqueueWebhookEvent(
      tx,
      "ORDER_CREATED",
      {
        orderId: order.id,
        number: order.number,
        status: order.status,
      },
      order.channelId,
    );

    await enqueueWebhookEvent(
      tx,
      "ORDER_UPDATED",
      {
        orderId: order.id,
        status: order.status,
      },
      order.channelId,
    );

    return tx.order.findUniqueOrThrow({
      where: { id: order.id },
      include: {
        lines: true,
        fulfillments: true,
        payments: true,
      },
    });
  });
}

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

  return prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: orderId },
      include: {
        lines: true,
        stockReservations: {
          include: {
            stock: true,
          },
        },
      },
    });

    if (!order) {
      throw new AppError("Order not found.", "NOT_FOUND", 404);
    }

    assertPermission(actor, "manage_orders", order.channelId);

    if (order.status !== OrderStatus.UNFULFILLED && order.status !== OrderStatus.PARTIALLY_FULFILLED) {
      throw new AppError("Order cannot be fulfilled in its current state.", "INVALID_INPUT", 409);
    }

    const orderLineMap = new Map(order.lines.map((line) => [line.id, line]));

    for (const lineInput of lines) {
      const orderLine = orderLineMap.get(lineInput.orderLineId);
      if (!orderLine) {
        throw new AppError("Order line not found.", "NOT_FOUND", 404);
      }

      const remaining = orderLine.quantity - orderLine.quantityFulfilled;
      if (lineInput.quantity > remaining) {
        throw new AppError("Invalid fulfillment quantity.", "INVALID_INPUT", 400);
      }

      const reservations = order.stockReservations.filter(
        (reservation) => reservation.stock.warehouseId === warehouseId && reservation.stock.variantId === orderLine.variantId,
      );
      const allocated = reservations.reduce((sum, reservation) => sum + reservation.quantity, 0);

      if (allocated < lineInput.quantity) {
        throw new AppError("Not enough allocated stock in the selected warehouse.", "INSUFFICIENT_STOCK", 409);
      }
    }

    const fulfillment = await tx.fulfillment.create({
      data: {
        orderId,
        warehouseId,
        status: FulfillmentStatus.FULFILLED,
        lines: {
          create: lines.map((line) => ({
            orderLineId: line.orderLineId,
            quantity: line.quantity,
          })),
        },
      },
      include: {
        lines: true,
      },
    });

    for (const lineInput of lines) {
      const orderLine = orderLineMap.get(lineInput.orderLineId)!;
      let remaining = lineInput.quantity;
      const reservations = order.stockReservations.filter(
        (reservation) => reservation.stock.warehouseId === warehouseId && reservation.stock.variantId === orderLine.variantId,
      );

      for (const reservation of reservations) {
        if (remaining <= 0) {
          break;
        }

        const consume = Math.min(reservation.quantity, remaining);

        await tx.stock.update({
          where: { id: reservation.stockId },
          data: {
            allocated: {
              decrement: consume,
            },
            quantity: {
              decrement: consume,
            },
          },
        });

        await tx.stockMovement.create({
          data: {
            stockId: reservation.stockId,
            type: StockMovementType.FULFILL,
            quantityDelta: -consume,
            reference: fulfillment.id,
            note: "Fulfilled order allocation",
            createdById: actor?.kind === "user" ? actor.id : undefined,
          },
        });

        if (consume === reservation.quantity) {
          await tx.stockReservation.delete({
            where: { id: reservation.id },
          });
        } else {
          await tx.stockReservation.update({
            where: { id: reservation.id },
            data: {
              quantity: reservation.quantity - consume,
            },
          });
        }

        remaining -= consume;
      }

      await tx.orderLine.update({
        where: { id: orderLine.id },
        data: {
          quantityFulfilled: {
            increment: lineInput.quantity,
          },
        },
      });
    }

    const refreshedOrder = await tx.order.findUniqueOrThrow({
      where: { id: orderId },
      include: {
        lines: true,
      },
    });
    const fullyFulfilled = refreshedOrder.lines.every((line) => line.quantityFulfilled >= line.quantity);

    await tx.order.update({
      where: { id: orderId },
      data: {
        status: fullyFulfilled ? OrderStatus.FULFILLED : OrderStatus.PARTIALLY_FULFILLED,
      },
    });

    await tx.auditLog.create({
      data: {
        entityType: "order",
        entityId: orderId,
        action: "order.fulfillment_created",
        channelId: order.channelId,
        actorUserId: actor?.kind === "user" ? actor.id : undefined,
        actorAppId: actor?.kind === "app" ? actor.id : undefined,
        payload: toJson({
          fulfillmentId: fulfillment.id,
        }),
      },
    });

    await enqueueWebhookEvent(
      tx,
      "FULFILLMENT_CREATED",
      {
        orderId,
        fulfillmentId: fulfillment.id,
      },
      order.channelId,
    );

    return tx.order.findUniqueOrThrow({
      where: { id: orderId },
      include: {
        lines: true,
        fulfillments: {
          include: {
            lines: true,
          },
        },
      },
    });
  });
}

export async function cancelOrder(orderId: string, actor?: Actor | null) {
  return prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: orderId },
      include: {
        stockReservations: true,
      },
    });

    if (!order) {
      throw new AppError("Order not found.", "NOT_FOUND", 404);
    }

    assertPermission(actor, "manage_orders", order.channelId);

    if (order.status === OrderStatus.CANCELED) {
      return order;
    }

    for (const reservation of order.stockReservations) {
      await tx.stock.update({
        where: { id: reservation.stockId },
        data: {
          allocated: {
            decrement: reservation.quantity,
          },
        },
      });

      await tx.stockReservation.delete({
        where: { id: reservation.id },
      });

      await tx.stockMovement.create({
        data: {
          stockId: reservation.stockId,
          type: StockMovementType.RELEASE,
          quantityDelta: -reservation.quantity,
          reference: order.number,
          note: "Released canceled order allocation",
          createdById: actor?.kind === "user" ? actor.id : undefined,
        },
      });
    }

    await tx.order.update({
      where: { id: orderId },
      data: {
        status: OrderStatus.CANCELED,
      },
    });

    await enqueueWebhookEvent(
      tx,
      "ORDER_UPDATED",
      {
        orderId,
        status: OrderStatus.CANCELED,
      },
      order.channelId,
    );

    return tx.order.findUniqueOrThrow({
      where: { id: orderId },
      include: {
        lines: true,
        payments: true,
      },
    });
  });
}

export async function refundOrder(orderId: string, amount: number, reason: string | null, idempotencyKey: string, actor?: Actor | null) {
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new AppError("Refund amount is invalid.", "INVALID_REFUND", 400);
  }
  if (typeof idempotencyKey !== "string" || idempotencyKey.trim().length === 0) {
    throw new AppError("Refund idempotency key is required.", "INVALID_REFUND", 400);
  }

  return prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: orderId },
      include: {
        payments: true,
        refunds: true,
      },
    });

    if (!order) {
      throw new AppError("Order not found.", "NOT_FOUND", 404);
    }

    assertPermission(actor, "manage_orders", order.channelId);

    const payment = order.payments[0];
    if (!payment) {
      throw new AppError("Order does not have a captured payment to refund.", "INVALID_REFUND", 409);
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

    if (payment.amountCaptured <= 0 || amount > payment.amountCaptured) {
      throw new AppError("Refund amount is invalid.", "INVALID_REFUND", 400);
    }

    const recorded = await createPaymentTransaction(tx, {
      paymentId: payment.id,
      kind: PaymentTransactionKind.REFUND,
      amount,
      status: amount === payment.amountCaptured ? PaymentStatus.REFUNDED : PaymentStatus.PARTIALLY_REFUNDED,
      idempotencyKey,
      payload: {
        orderId,
        reason,
      },
    });

    if (!recorded.created) {
      return tx.order.findUniqueOrThrow({
        where: { id: orderId },
        include: {
          refunds: true,
          payments: true,
        },
      });
    }

    await tx.refund.create({
      data: {
        orderId,
        paymentId: payment.id,
        amount,
        reason: reason ?? undefined,
        status: RefundStatus.SUCCEEDED,
      },
    });

    const newCapturedAmount = payment.amountCaptured - amount;
    const paymentStatus = newCapturedAmount === 0 ? PaymentStatus.REFUNDED : PaymentStatus.PARTIALLY_REFUNDED;

    await tx.payment.update({
      where: { id: payment.id },
      data: {
        amountCaptured: newCapturedAmount,
        status: paymentStatus,
      },
    });

    await tx.order.update({
      where: { id: orderId },
      data: {
        paymentStatus,
      },
    });

    await tx.auditLog.create({
      data: {
        entityType: "order",
        entityId: orderId,
        action: "order.refunded",
        channelId: order.channelId,
        actorUserId: actor?.kind === "user" ? actor.id : undefined,
        actorAppId: actor?.kind === "app" ? actor.id : undefined,
        payload: toJson({
          amount,
          reason,
        }),
      },
    });

    await enqueueWebhookEvent(
      tx,
      "PAYMENT_UPDATED",
      {
        orderId,
        paymentId: payment.id,
        refundedAmount: amount,
        status: paymentStatus,
      },
      order.channelId,
    );

    return tx.order.findUniqueOrThrow({
      where: { id: orderId },
      include: {
        refunds: true,
        payments: true,
      },
    });
  });
}

export async function listOrders(first = 20, after?: string) {
  const orders = await prisma.order.findMany({
    take: first + 1,
    skip: after ? 1 : 0,
    cursor: after ? { id: after } : undefined,
    orderBy: {
      createdAt: "desc",
    },
    include: {
      lines: true,
      fulfillments: true,
      customer: true,
      channel: true,
      payments: true,
      refunds: true,
    },
  });

  return {
    items: orders.slice(0, first),
    hasNextPage: orders.length > first,
    endCursor: orders[first - 1]?.id ?? null,
  };
}
