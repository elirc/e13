import {
  CheckoutStatus,
  PaymentStatus,
  PaymentTransactionKind,
  Prisma,
  PromotionType,
  StockMovementType,
} from "@prisma/client";

import { AppError } from "@/lib/errors";
import { parseJson } from "@/lib/json";
import { prisma } from "@/lib/prisma";
import { type AddressInput, apportionAmount, calculateDiscount, type CheckoutLineInput, isActiveWindow, productMatchesRule } from "@/lib/commerce/helpers";
import { createPaymentTransaction, enqueueWebhookEvent } from "@/lib/commerce/webhooks";

type Tx = Prisma.TransactionClient;

async function createAddress(tx: Tx, input: AddressInput, customerId?: string | null) {
  return tx.address.create({
    data: {
      ...input,
      customerId: customerId ?? undefined,
    },
  });
}

async function getCheckoutForPricing(tx: Tx, checkoutId: string) {
  const checkout = await tx.checkout.findUnique({
    where: { id: checkoutId },
    include: {
      channel: {
        include: {
          warehouseLinks: true,
          shippingZoneLinks: {
            include: {
              shippingZone: {
                include: {
                  methods: true,
                },
              },
            },
          },
        },
      },
      lines: {
        include: {
          variant: {
            include: {
              product: {
                include: {
                  taxClass: true,
                  collectionLinks: true,
                  channelListings: true,
                },
              },
              channelListings: true,
            },
          },
        },
      },
      shippingMethod: {
        include: {
          shippingZone: true,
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

  const channelId = checkout.channelId;

  checkout.lines.forEach((line) => {
    line.variant.product.channelListings = line.variant.product.channelListings.filter((listing) => listing.channelId === channelId);
    line.variant.channelListings = line.variant.channelListings.filter((listing) => listing.channelId === channelId);
  });

  return checkout;
}

async function getActivePromotions(tx: Tx, channelId: string, type: PromotionType) {
  const promotions = await tx.promotion.findMany({
    where: {
      channelId,
      type,
      isActive: true,
    },
  });

  return promotions.filter((promotion) => isActiveWindow(promotion.startsAt, promotion.endsAt));
}

async function resolveShippingMethodsInternal(tx: Tx, checkoutId: string) {
  const checkout = await getCheckoutForPricing(tx, checkoutId);
  const countryCode = checkout.shippingAddress?.countryCode;
  const subtotal = checkout.lines.reduce((sum, line) => sum + line.lineTotalAmount, 0);
  const totalWeight = checkout.lines.reduce((sum, line) => {
    const weight = line.variant.weightGrams ?? line.variant.product.weightGrams ?? 0;
    return sum + weight * line.quantity;
  }, 0);

  return checkout.channel.shippingZoneLinks
    .flatMap((link) => link.shippingZone.methods.map((method) => ({ method, zone: link.shippingZone })))
    .filter(({ zone, method }) => {
      const countries = parseJson<string[]>(zone.countries, []);
      const matchesCountry = !countryCode || countries.length === 0 || countries.includes(countryCode);

      if (!matchesCountry) {
        return false;
      }

      if (method.type === "PRICE") {
        if (method.minSubtotalAmount !== null && subtotal < method.minSubtotalAmount) {
          return false;
        }
        if (method.maxSubtotalAmount !== null && subtotal > method.maxSubtotalAmount) {
          return false;
        }
      }

      if (method.type === "WEIGHT") {
        if (method.minWeightGrams !== null && totalWeight < method.minWeightGrams) {
          return false;
        }
        if (method.maxWeightGrams !== null && totalWeight > method.maxWeightGrams) {
          return false;
        }
      }

      return true;
    })
    .map(({ method }) => method);
}

export async function resolveShippingMethods(checkoutId: string) {
  return prisma.$transaction((tx) => resolveShippingMethodsInternal(tx, checkoutId));
}

async function syncCheckoutReservations(tx: Tx, checkoutId: string) {
  const checkout = await tx.checkout.findUnique({
    where: { id: checkoutId },
    include: {
      channel: {
        include: {
          warehouseLinks: true,
        },
      },
      lines: {
        include: {
          variant: true,
        },
      },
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

  const warehouseIds = checkout.channel.warehouseLinks.map((link) => link.warehouseId);

  for (const line of checkout.lines) {
    if (!line.variant.trackInventory) {
      continue;
    }

    const existingReservations = checkout.reservations.filter((reservation) => reservation.stock.variantId === line.variantId);
    const existingReserved = existingReservations.reduce((sum, reservation) => sum + reservation.quantity, 0);
    const delta = line.quantity - existingReserved;

    if (delta > 0) {
      const stocks = await tx.stock.findMany({
        where: {
          variantId: line.variantId,
          warehouseId: {
            in: warehouseIds,
          },
        },
        orderBy: {
          quantity: "desc",
        },
      });

      let remaining = delta;

      for (const stock of stocks) {
        if (remaining <= 0) {
          break;
        }

        const available = stock.quantity - stock.allocated - stock.reserved;
        if (available <= 0) {
          continue;
        }

        const reserveQuantity = Math.min(available, remaining);
        const existing = existingReservations.find((reservation) => reservation.stockId === stock.id);

        await tx.stock.update({
          where: { id: stock.id },
          data: {
            reserved: {
              increment: reserveQuantity,
            },
          },
        });

        if (existing) {
          await tx.stockReservation.update({
            where: { id: existing.id },
            data: {
              quantity: existing.quantity + reserveQuantity,
            },
          });
        } else {
          await tx.stockReservation.create({
            data: {
              stockId: stock.id,
              checkoutId,
              quantity: reserveQuantity,
              expiresAt: checkout.expiresAt,
            },
          });
        }

        await tx.stockMovement.create({
          data: {
            stockId: stock.id,
            type: StockMovementType.RESERVE,
            quantityDelta: reserveQuantity,
            reference: checkout.token,
            note: "Reserved for checkout",
          },
        });

        remaining -= reserveQuantity;
      }

      if (remaining > 0) {
        throw new AppError(`Insufficient stock for variant ${line.variantId}.`, "INSUFFICIENT_STOCK", 409);
      }
    }

    if (delta < 0) {
      let remainingToRelease = Math.abs(delta);

      for (const reservation of existingReservations) {
        if (remainingToRelease <= 0) {
          break;
        }

        const releaseQuantity = Math.min(reservation.quantity, remainingToRelease);

        await tx.stock.update({
          where: { id: reservation.stockId },
          data: {
            reserved: {
              decrement: releaseQuantity,
            },
          },
        });

        await tx.stockMovement.create({
          data: {
            stockId: reservation.stockId,
            type: StockMovementType.RELEASE,
            quantityDelta: -releaseQuantity,
            reference: checkout.token,
            note: "Released checkout reservation",
          },
        });

        if (releaseQuantity === reservation.quantity) {
          await tx.stockReservation.delete({
            where: { id: reservation.id },
          });
        } else {
          await tx.stockReservation.update({
            where: { id: reservation.id },
            data: {
              quantity: reservation.quantity - releaseQuantity,
            },
          });
        }

        remainingToRelease -= releaseQuantity;
      }
    }
  }

  const variantIds = new Set(checkout.lines.map((line) => line.variantId));
  const staleReservations = checkout.reservations.filter((reservation) => !variantIds.has(reservation.stock.variantId));

  for (const reservation of staleReservations) {
    await tx.stock.update({
      where: { id: reservation.stockId },
      data: {
        reserved: {
          decrement: reservation.quantity,
        },
      },
    });

    await tx.stockReservation.delete({
      where: { id: reservation.id },
    });
  }
}

export async function recalculateCheckoutInternal(tx: Tx, checkoutId: string) {
  const checkout = await getCheckoutForPricing(tx, checkoutId);

  if (checkout.status !== CheckoutStatus.OPEN) {
    return checkout;
  }

  const catalogPromotions = await getActivePromotions(tx, checkout.channelId, PromotionType.CATALOG);
  const orderPromotions = await getActivePromotions(tx, checkout.channelId, PromotionType.ORDER);
  const voucher = checkout.voucherCode
    ? await tx.voucher.findFirst({
        where: {
          code: checkout.voucherCode,
          channelId: checkout.channelId,
          isActive: true,
        },
      })
    : null;

  const lineBreakdown = checkout.lines.map((line) => {
    const productListing = line.variant.product.channelListings[0];
    const variantListing = line.variant.channelListings.find((listing) => listing.channelId === checkout.channelId);

    if (!productListing?.isPublished || !variantListing?.isAvailableForPurchase) {
      throw new AppError(`Variant ${line.variant.sku} is not purchasable in this channel.`, "NOT_PURCHASABLE", 409);
    }

    if (variantListing.currencyCode !== checkout.currencyCode) {
      throw new AppError("Currency mismatch between checkout and channel listing.", "CURRENCY_MISMATCH", 409);
    }

    const matchingPromotions = catalogPromotions.filter((promotion) =>
      productMatchesRule(line.variant.product, parseJson<{ productIds?: string[]; categoryIds?: string[]; collectionIds?: string[] }>(promotion.rules, {})),
    );

    const baseUnitPrice = variantListing.priceAmount;
    const bestCatalogDiscount = matchingPromotions.reduce((best, promotion) => {
      const candidate = calculateDiscount(baseUnitPrice, promotion.rewardType, promotion.rewardValue);
      return Math.max(best, candidate);
    }, 0);

    const unitPriceAmount = Math.max(baseUnitPrice - bestCatalogDiscount, 0);

    return {
      line,
      unitPriceAmount,
      lineTotalAmount: unitPriceAmount * line.quantity,
      taxRateBasisPoints: line.variant.product.taxClass?.rateBasisPoints ?? 0,
    };
  });

  const subtotal = lineBreakdown.reduce((sum, line) => sum + line.lineTotalAmount, 0);
  const orderDiscount = orderPromotions.reduce((best, promotion) => {
    const rule = parseJson<{ minSubtotalAmount?: number }>(promotion.rules, {});
    if (rule.minSubtotalAmount && subtotal < rule.minSubtotalAmount) {
      return best;
    }
    return Math.max(best, calculateDiscount(subtotal, promotion.rewardType, promotion.rewardValue));
  }, 0);

  let voucherDiscount = 0;
  if (voucher) {
    if (!isActiveWindow(voucher.startsAt, voucher.endsAt)) {
      throw new AppError("Voucher is not active.", "INVALID_VOUCHER", 409);
    }
    if (voucher.usageLimit !== null && voucher.usedCount >= voucher.usageLimit) {
      throw new AppError("Voucher usage limit has been reached.", "INVALID_VOUCHER", 409);
    }
    if (voucher.minSubtotalAmount !== null && subtotal < voucher.minSubtotalAmount) {
      throw new AppError("Checkout does not meet the voucher minimum subtotal.", "INVALID_VOUCHER", 409);
    }

    voucherDiscount = calculateDiscount(Math.max(subtotal - orderDiscount, 0), voucher.rewardType, voucher.rewardValue);
  }

  const requiresShipping = lineBreakdown.some(({ line }) => line.variant.requiresShipping);
  const availableShippingMethods = await resolveShippingMethodsInternal(tx, checkout.id);

  if (checkout.shippingMethodId && !availableShippingMethods.some((method) => method.id === checkout.shippingMethodId)) {
    await tx.checkout.update({
      where: { id: checkout.id },
      data: {
        shippingMethodId: null,
      },
    });
    checkout.shippingMethod = null;
  }

  const shippingAmount = requiresShipping ? checkout.shippingMethod?.rateAmount ?? 0 : 0;
  const orderDiscountShares = apportionAmount(orderDiscount, lineBreakdown.map((line) => line.lineTotalAmount));
  const voucherShares = apportionAmount(voucherDiscount, lineBreakdown.map((line) => line.lineTotalAmount));
  const taxAmount = lineBreakdown.reduce((sum, entry, index) => {
    const taxable = Math.max(entry.lineTotalAmount - orderDiscountShares[index] - voucherShares[index], 0);
    return sum + Math.round((taxable * entry.taxRateBasisPoints) / 10_000);
  }, 0);

  const totalAmount = Math.max(subtotal - orderDiscount - voucherDiscount + shippingAmount + taxAmount, 0);

  for (const entry of lineBreakdown) {
    await tx.checkoutLine.update({
      where: { id: entry.line.id },
      data: {
        unitPriceAmount: entry.unitPriceAmount,
        lineTotalAmount: entry.lineTotalAmount,
      },
    });
  }

  await tx.checkout.update({
    where: { id: checkout.id },
    data: {
      subtotalAmount: subtotal,
      discountAmount: orderDiscount + voucherDiscount,
      shippingAmount,
      taxAmount,
      totalAmount,
    },
  });

  await syncCheckoutReservations(tx, checkout.id);

  return tx.checkout.findUniqueOrThrow({
    where: { id: checkout.id },
    include: {
      channel: true,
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
      shippingMethod: true,
      payments: true,
    },
  });
}

export async function recalculateCheckout(checkoutId: string) {
  return prisma.$transaction((tx) => recalculateCheckoutInternal(tx, checkoutId));
}

export async function createCheckout(input: { channelSlug: string; email: string; customerId?: string | null }) {
  const channel = await prisma.channel.findUnique({
    where: { slug: input.channelSlug },
  });

  if (!channel || !channel.isActive) {
    throw new AppError("Channel not found.", "NOT_FOUND", 404);
  }

  return prisma.checkout.create({
    data: {
      token: crypto.randomUUID(),
      email: input.email.toLowerCase(),
      customerId: input.customerId ?? undefined,
      channelId: channel.id,
      currencyCode: channel.currencyCode,
      expiresAt: new Date(Date.now() + 1000 * 60 * 60 * 24),
    },
    include: {
      channel: true,
      lines: true,
    },
  });
}

export async function setCheckoutEmail(checkoutToken: string, email: string) {
  const checkout = await prisma.checkout.findUnique({
    where: { token: checkoutToken },
  });

  if (!checkout) {
    throw new AppError("Checkout not found.", "NOT_FOUND", 404);
  }

  await prisma.checkout.update({
    where: { id: checkout.id },
    data: {
      email: email.toLowerCase(),
    },
  });

  return recalculateCheckout(checkout.id);
}

export async function setCheckoutLine(checkoutToken: string, input: CheckoutLineInput) {
  return prisma.$transaction(async (tx) => {
    const checkout = await tx.checkout.findUnique({
      where: { token: checkoutToken },
    });

    if (!checkout) {
      throw new AppError("Checkout not found.", "NOT_FOUND", 404);
    }

    const variant = await tx.productVariant.findUnique({
      where: { id: input.variantId },
      include: {
        product: {
          include: {
            channelListings: true,
          },
        },
        channelListings: true,
      },
    });

    if (!variant) {
      throw new AppError("Variant not found.", "NOT_FOUND", 404);
    }

    const productListing = variant.product.channelListings.find((listing) => listing.channelId === checkout.channelId);
    const variantListing = variant.channelListings.find((listing) => listing.channelId === checkout.channelId);

    if (!productListing?.isPublished || !variantListing?.isAvailableForPurchase) {
      throw new AppError("Variant is not purchasable in this channel.", "NOT_PURCHASABLE", 409);
    }

    const existing = await tx.checkoutLine.findUnique({
      where: {
        checkoutId_variantId: {
          checkoutId: checkout.id,
          variantId: input.variantId,
        },
      },
    });

    if (input.quantity <= 0) {
      if (existing) {
        await tx.checkoutLine.delete({
          where: { id: existing.id },
        });
      }
    } else if (existing) {
      await tx.checkoutLine.update({
        where: { id: existing.id },
        data: {
          quantity: input.quantity,
        },
      });
    } else {
      await tx.checkoutLine.create({
        data: {
          checkoutId: checkout.id,
          variantId: input.variantId,
          quantity: input.quantity,
        },
      });
    }

    return recalculateCheckoutInternal(tx, checkout.id);
  });
}

export async function setCheckoutAddresses(
  checkoutToken: string,
  shippingAddress: AddressInput | null,
  billingAddress: AddressInput,
) {
  return prisma.$transaction(async (tx) => {
    const checkout = await tx.checkout.findUnique({
      where: { token: checkoutToken },
    });

    if (!checkout) {
      throw new AppError("Checkout not found.", "NOT_FOUND", 404);
    }

    const billing = await createAddress(tx, billingAddress, checkout.customerId);
    const shipping = shippingAddress ? await createAddress(tx, shippingAddress, checkout.customerId) : null;

    await tx.checkout.update({
      where: { id: checkout.id },
      data: {
        billingAddressId: billing.id,
        shippingAddressId: shipping?.id ?? null,
      },
    });

    return recalculateCheckoutInternal(tx, checkout.id);
  });
}

export async function selectCheckoutShippingMethod(checkoutToken: string, shippingMethodId: string) {
  return prisma.$transaction(async (tx) => {
    const checkout = await tx.checkout.findUnique({
      where: { token: checkoutToken },
    });

    if (!checkout) {
      throw new AppError("Checkout not found.", "NOT_FOUND", 404);
    }

    const availableMethods = await resolveShippingMethodsInternal(tx, checkout.id);
    if (!availableMethods.some((method) => method.id === shippingMethodId)) {
      throw new AppError("Shipping method is not valid for this checkout.", "INVALID_SHIPPING_METHOD", 409);
    }

    await tx.checkout.update({
      where: { id: checkout.id },
      data: {
        shippingMethodId,
      },
    });

    return recalculateCheckoutInternal(tx, checkout.id);
  });
}

export async function applyVoucher(checkoutToken: string, voucherCode: string | null) {
  return prisma.$transaction(async (tx) => {
    const checkout = await tx.checkout.findUnique({
      where: { token: checkoutToken },
    });

    if (!checkout) {
      throw new AppError("Checkout not found.", "NOT_FOUND", 404);
    }

    await tx.checkout.update({
      where: { id: checkout.id },
      data: {
        voucherCode: voucherCode?.toUpperCase() ?? null,
      },
    });

    return recalculateCheckoutInternal(tx, checkout.id);
  });
}

export async function createDummyPayment(checkoutToken: string, idempotencyKey: string) {
  return prisma.$transaction(async (tx) => {
    const checkout = await tx.checkout.findUnique({
      where: { token: checkoutToken },
      include: {
        payments: true,
      },
    });

    if (!checkout) {
      throw new AppError("Checkout not found.", "NOT_FOUND", 404);
    }

    const recalculated = await recalculateCheckoutInternal(tx, checkout.id);

    let payment = checkout.payments.find((existing) => existing.gateway === "dummy");
    if (!payment) {
      payment = await tx.payment.create({
        data: {
          checkoutId: checkout.id,
          gateway: "dummy",
          currencyCode: checkout.currencyCode,
        },
      });
    }

    const recorded = await createPaymentTransaction(tx, {
      paymentId: payment.id,
      kind: PaymentTransactionKind.AUTHORIZE,
      amount: recalculated.totalAmount,
      status: PaymentStatus.AUTHORIZED,
      idempotencyKey,
      payload: {
        gateway: "dummy",
      },
    });

    if (recorded.created) {
      payment = await tx.payment.update({
        where: { id: payment.id },
        data: {
          status: PaymentStatus.AUTHORIZED,
          amountAuthorized: recalculated.totalAmount,
        },
      });

      await enqueueWebhookEvent(
        tx,
        "PAYMENT_UPDATED",
        {
          paymentId: payment.id,
          checkoutId: checkout.id,
          amountAuthorized: payment.amountAuthorized,
          status: payment.status,
        },
        checkout.channelId,
      );
    }

    return payment;
  });
}

export async function getCheckoutByToken(token: string) {
  const checkout = await prisma.checkout.findUnique({
    where: { token },
    include: {
      channel: true,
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
      shippingMethod: true,
      payments: true,
    },
  });

  if (!checkout) {
    throw new AppError("Checkout not found.", "NOT_FOUND", 404);
  }

  return checkout;
}

export async function getAvailableShippingMethods(checkoutToken: string) {
  const checkout = await prisma.checkout.findUnique({
    where: { token: checkoutToken },
  });

  if (!checkout) {
    throw new AppError("Checkout not found.", "NOT_FOUND", 404);
  }

  return resolveShippingMethods(checkout.id);
}
