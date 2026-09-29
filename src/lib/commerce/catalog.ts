import { DiscountValueType, PromotionType, StockMovementType } from "@prisma/client";

import { generateAppToken, hashAppToken } from "@/lib/auth";
import { AppError } from "@/lib/errors";
import { toJson } from "@/lib/json";
import { prisma } from "@/lib/prisma";
import { type PromotionRule } from "@/lib/commerce/helpers";
import { getPendingWebhookCount } from "@/lib/commerce/webhooks";

export async function upsertChannel(input: {
  id?: string;
  slug: string;
  name: string;
  currencyCode: string;
  defaultCountryCode: string;
}) {
  if (input.id) {
    return prisma.channel.update({
      where: { id: input.id },
      data: {
        slug: input.slug,
        name: input.name,
        currencyCode: input.currencyCode,
        defaultCountryCode: input.defaultCountryCode,
      },
    });
  }

  return prisma.channel.create({
    data: {
      slug: input.slug,
      name: input.name,
      currencyCode: input.currencyCode,
      defaultCountryCode: input.defaultCountryCode,
    },
  });
}

export async function upsertWarehouse(input: {
  id?: string;
  slug: string;
  name: string;
  street1: string;
  city: string;
  postalCode: string;
  countryCode: string;
}) {
  if (input.id) {
    return prisma.warehouse.update({
      where: { id: input.id },
      data: input,
    });
  }

  return prisma.warehouse.create({
    data: input,
  });
}

export async function assignWarehouseToChannel(channelId: string, warehouseId: string) {
  return prisma.channelWarehouse.upsert({
    where: {
      channelId_warehouseId: {
        channelId,
        warehouseId,
      },
    },
    update: {},
    create: {
      channelId,
      warehouseId,
    },
  });
}

export async function upsertProduct(input: {
  id?: string;
  productTypeId: string;
  categoryId?: string | null;
  taxClassId?: string | null;
  name: string;
  slug: string;
  description?: string | null;
  variant: {
    id?: string;
    sku: string;
    name: string;
    requiresShipping?: boolean;
    trackInventory?: boolean;
  };
}) {
  if (input.id) {
    const product = await prisma.product.update({
      where: { id: input.id },
      data: {
        name: input.name,
        slug: input.slug,
        description: input.description ?? null,
        productTypeId: input.productTypeId,
        categoryId: input.categoryId ?? null,
        taxClassId: input.taxClassId ?? null,
      },
    });

    await prisma.productVariant.upsert({
      where: input.variant.id ? { id: input.variant.id } : { sku: input.variant.sku },
      update: {
        name: input.variant.name,
        sku: input.variant.sku,
        requiresShipping: input.variant.requiresShipping ?? true,
        trackInventory: input.variant.trackInventory ?? true,
      },
      create: {
        productId: product.id,
        name: input.variant.name,
        sku: input.variant.sku,
        requiresShipping: input.variant.requiresShipping ?? true,
        trackInventory: input.variant.trackInventory ?? true,
      },
    });

    return prisma.product.findUniqueOrThrow({
      where: { id: product.id },
      include: {
        variants: true,
      },
    });
  }

  return prisma.product.create({
    data: {
      name: input.name,
      slug: input.slug,
      description: input.description ?? null,
      productTypeId: input.productTypeId,
      categoryId: input.categoryId ?? null,
      taxClassId: input.taxClassId ?? null,
      variants: {
        create: {
          name: input.variant.name,
          sku: input.variant.sku,
          requiresShipping: input.variant.requiresShipping ?? true,
          trackInventory: input.variant.trackInventory ?? true,
        },
      },
    },
    include: {
      variants: true,
    },
  });
}

export async function publishVariantInChannel(input: {
  productId: string;
  variantId: string;
  channelId: string;
  priceAmount: number;
  compareAtAmount?: number | null;
  isPublished?: boolean;
}) {
  await prisma.productChannelListing.upsert({
    where: {
      productId_channelId: {
        productId: input.productId,
        channelId: input.channelId,
      },
    },
    update: {
      isPublished: input.isPublished ?? true,
      visibleInListings: true,
      publishedAt: new Date(),
    },
    create: {
      productId: input.productId,
      channelId: input.channelId,
      isPublished: input.isPublished ?? true,
      visibleInListings: true,
      publishedAt: new Date(),
    },
  });

  const channel = await prisma.channel.findUniqueOrThrow({
    where: { id: input.channelId },
  });

  return prisma.variantChannelListing.upsert({
    where: {
      variantId_channelId: {
        variantId: input.variantId,
        channelId: input.channelId,
      },
    },
    update: {
      priceAmount: input.priceAmount,
      compareAtAmount: input.compareAtAmount ?? null,
      isAvailableForPurchase: true,
      currencyCode: channel.currencyCode,
    },
    create: {
      variantId: input.variantId,
      channelId: input.channelId,
      priceAmount: input.priceAmount,
      compareAtAmount: input.compareAtAmount ?? null,
      isAvailableForPurchase: true,
      currencyCode: channel.currencyCode,
    },
  });
}

export async function adjustStock(input: {
  variantId: string;
  warehouseId: string;
  quantityDelta: number;
  note?: string | null;
  actorUserId?: string;
}) {
  const current = await prisma.stock.findUnique({
    where: {
      variantId_warehouseId: {
        variantId: input.variantId,
        warehouseId: input.warehouseId,
      },
    },
  });

  const nextQuantity = (current?.quantity ?? 0) + input.quantityDelta;
  if (nextQuantity < 0) {
    throw new AppError("Stock quantity cannot become negative.", "INVALID_STOCK", 400);
  }

  const stock = await prisma.stock.upsert({
    where: {
      variantId_warehouseId: {
        variantId: input.variantId,
        warehouseId: input.warehouseId,
      },
    },
    update: {
      quantity: {
        increment: input.quantityDelta,
      },
    },
    create: {
      variantId: input.variantId,
      warehouseId: input.warehouseId,
      quantity: nextQuantity,
    },
  });

  await prisma.stockMovement.create({
    data: {
      stockId: stock.id,
      type: StockMovementType.ADJUST,
      quantityDelta: input.quantityDelta,
      note: input.note ?? "Manual stock adjustment",
      createdById: input.actorUserId,
    },
  });

  return prisma.stock.findUniqueOrThrow({
    where: { id: stock.id },
    include: {
      variant: {
        include: {
          product: true,
        },
      },
      warehouse: true,
    },
  });
}

export async function createPromotion(input: {
  channelId: string;
  name: string;
  type: PromotionType;
  rewardType: DiscountValueType;
  rewardValue: number;
  rules: PromotionRule;
}) {
  return prisma.promotion.create({
    data: {
      channelId: input.channelId,
      name: input.name,
      type: input.type,
      rewardType: input.rewardType,
      rewardValue: input.rewardValue,
      rules: toJson(input.rules),
    },
  });
}

export async function createVoucher(input: {
  channelId: string;
  code: string;
  rewardType: DiscountValueType;
  rewardValue: number;
  minSubtotalAmount?: number | null;
  usageLimit?: number | null;
}) {
  return prisma.voucher.create({
    data: {
      channelId: input.channelId,
      code: input.code.toUpperCase(),
      rewardType: input.rewardType,
      rewardValue: input.rewardValue,
      minSubtotalAmount: input.minSubtotalAmount ?? null,
      usageLimit: input.usageLimit ?? null,
    },
  });
}

export async function createAppRegistration(input: {
  channelId?: string | null;
  name: string;
  identifier: string;
  scopes: string[];
  channelScope?: string[];
}) {
  const plainToken = generateAppToken();
  const app = await prisma.app.create({
    data: {
      channelId: input.channelId ?? undefined,
      name: input.name,
      identifier: input.identifier,
      scopes: toJson(input.scopes),
      channelScope: toJson(input.channelScope ?? []),
      tokenHash: hashAppToken(plainToken),
    },
  });

  return {
    app,
    token: plainToken,
  };
}

export async function createWebhookRegistration(input: {
  appId: string;
  name: string;
  eventType: string;
  targetUrl: string;
  secret: string;
}) {
  return prisma.webhook.create({
    data: input,
  });
}

export async function getDashboardSnapshot() {
  const [channels, products, variants, orders, customers, pendingWebhooks] = await Promise.all([
    prisma.channel.count(),
    prisma.product.count(),
    prisma.productVariant.count(),
    prisma.order.count(),
    prisma.customer.count(),
    getPendingWebhookCount(),
  ]);

  return {
    channels,
    products,
    variants,
    orders,
    customers,
    pendingWebhooks,
  };
}

export async function listProducts(first = 20, after?: string) {
  const products = await prisma.product.findMany({
    take: first + 1,
    skip: after ? 1 : 0,
    cursor: after ? { id: after } : undefined,
    orderBy: {
      createdAt: "desc",
    },
    include: {
      variants: {
        include: {
          channelListings: true,
        },
      },
      channelListings: {
        include: {
          channel: true,
        },
      },
      category: true,
    },
  });

  return {
    items: products.slice(0, first),
    hasNextPage: products.length > first,
    endCursor: products[first - 1]?.id ?? null,
  };
}

export async function listCustomers(first = 20, after?: string) {
  const customers = await prisma.customer.findMany({
    take: first + 1,
    skip: after ? 1 : 0,
    cursor: after ? { id: after } : undefined,
    orderBy: {
      createdAt: "desc",
    },
    include: {
      orders: true,
      addresses: true,
    },
  });

  return {
    items: customers.slice(0, first),
    hasNextPage: customers.length > first,
    endCursor: customers[first - 1]?.id ?? null,
  };
}
