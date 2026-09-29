"use server";

import { DiscountValueType, PromotionType } from "@prisma/client";
import { revalidatePath } from "next/cache";

import {
  adjustStock,
  assignWarehouseToChannel,
  cancelOrder,
  createAppRegistration,
  createFulfillment,
  createPromotion,
  createVoucher,
  createWebhookRegistration,
  publishVariantInChannel,
  refundOrder,
  upsertChannel,
  upsertProduct,
  upsertWarehouse,
} from "@/lib/commerce";

function toOptionalString(value: FormDataEntryValue | null) {
  const next = String(value ?? "").trim();
  return next.length ? next : null;
}

function toNumber(value: FormDataEntryValue | null) {
  return Number(String(value ?? "0"));
}

export async function saveChannelAction(formData: FormData) {
  await upsertChannel({
    slug: String(formData.get("slug") ?? ""),
    name: String(formData.get("name") ?? ""),
    currencyCode: String(formData.get("currencyCode") ?? "USD").toUpperCase(),
    defaultCountryCode: String(formData.get("defaultCountryCode") ?? "US").toUpperCase(),
  });

  revalidatePath("/admin");
  revalidatePath("/admin/channels");
}

export async function saveWarehouseAction(formData: FormData) {
  await upsertWarehouse({
    slug: String(formData.get("slug") ?? ""),
    name: String(formData.get("name") ?? ""),
    street1: String(formData.get("street1") ?? ""),
    city: String(formData.get("city") ?? ""),
    postalCode: String(formData.get("postalCode") ?? ""),
    countryCode: String(formData.get("countryCode") ?? "US").toUpperCase(),
  });

  revalidatePath("/admin/channels");
  revalidatePath("/admin/inventory");
}

export async function assignWarehouseAction(formData: FormData) {
  await assignWarehouseToChannel(String(formData.get("channelId")), String(formData.get("warehouseId")));
  revalidatePath("/admin/channels");
}

export async function saveProductAction(formData: FormData) {
  const product = await upsertProduct({
    productTypeId: String(formData.get("productTypeId") ?? ""),
    categoryId: toOptionalString(formData.get("categoryId")),
    taxClassId: toOptionalString(formData.get("taxClassId")),
    name: String(formData.get("name") ?? ""),
    slug: String(formData.get("slug") ?? ""),
    description: toOptionalString(formData.get("description")),
    variant: {
      sku: String(formData.get("sku") ?? ""),
      name: String(formData.get("variantName") ?? ""),
      requiresShipping: true,
      trackInventory: true,
    },
  });

  const channelId = toOptionalString(formData.get("channelId"));
  if (channelId) {
    await publishVariantInChannel({
      productId: product.id,
      variantId: product.variants[0].id,
      channelId,
      priceAmount: toNumber(formData.get("priceAmount")),
      compareAtAmount: toNumber(formData.get("compareAtAmount")) || null,
    });
  }

  revalidatePath("/admin");
  revalidatePath("/admin/products");
}

export async function adjustStockAction(formData: FormData) {
  await adjustStock({
    variantId: String(formData.get("variantId")),
    warehouseId: String(formData.get("warehouseId")),
    quantityDelta: toNumber(formData.get("quantityDelta")),
    note: toOptionalString(formData.get("note")),
  });

  revalidatePath("/admin/inventory");
  revalidatePath("/admin/products");
}

export async function cancelOrderAction(formData: FormData) {
  await cancelOrder(String(formData.get("orderId")));
  revalidatePath("/admin/orders");
}

export async function refundOrderAction(formData: FormData) {
  await refundOrder(
    String(formData.get("orderId")),
    toNumber(formData.get("amount")),
    toOptionalString(formData.get("reason")),
    `refund:${String(formData.get("orderId"))}:${Date.now()}`,
  );

  revalidatePath("/admin/orders");
}

export async function fulfillOrderAction(formData: FormData) {
  await createFulfillment(String(formData.get("orderId")), String(formData.get("warehouseId")), [
    {
      orderLineId: String(formData.get("orderLineId")),
      quantity: toNumber(formData.get("quantity")),
    },
  ]);

  revalidatePath("/admin/orders");
}

export async function createPromotionAction(formData: FormData) {
  await createPromotion({
    channelId: String(formData.get("channelId")),
    name: String(formData.get("name")),
    type: String(formData.get("type")) === "ORDER" ? PromotionType.ORDER : PromotionType.CATALOG,
    rewardType: String(formData.get("rewardType")) === "FIXED" ? DiscountValueType.FIXED : DiscountValueType.PERCENTAGE,
    rewardValue: toNumber(formData.get("rewardValue")),
    rules: {
      minSubtotalAmount: toNumber(formData.get("minSubtotalAmount")) || undefined,
    },
  });

  revalidatePath("/admin/promotions");
}

export async function createVoucherAction(formData: FormData) {
  await createVoucher({
    channelId: String(formData.get("channelId")),
    code: String(formData.get("code")),
    rewardType: String(formData.get("rewardType")) === "FIXED" ? DiscountValueType.FIXED : DiscountValueType.PERCENTAGE,
    rewardValue: toNumber(formData.get("rewardValue")),
    minSubtotalAmount: toNumber(formData.get("minSubtotalAmount")) || null,
    usageLimit: toNumber(formData.get("usageLimit")) || null,
  });

  revalidatePath("/admin/promotions");
}

export async function createAppAction(formData: FormData) {
  await createAppRegistration({
    channelId: toOptionalString(formData.get("channelId")),
    name: String(formData.get("name")),
    identifier: String(formData.get("identifier")),
    scopes: String(formData.get("scopes") ?? "manage_orders")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean),
    channelScope: String(formData.get("channelScope") ?? "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean),
  });

  revalidatePath("/admin/apps");
}

export async function createWebhookAction(formData: FormData) {
  await createWebhookRegistration({
    appId: String(formData.get("appId")),
    name: String(formData.get("name")),
    eventType: String(formData.get("eventType")),
    targetUrl: String(formData.get("targetUrl")),
    secret: String(formData.get("secret")),
  });

  revalidatePath("/admin/apps");
}
