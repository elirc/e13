import { DiscountValueType } from "@prisma/client";

export type PromotionRule = {
  productIds?: string[];
  categoryIds?: string[];
  collectionIds?: string[];
  minSubtotalAmount?: number;
};

export type AddressInput = {
  firstName: string;
  lastName: string;
  companyName?: string | null;
  street1: string;
  street2?: string | null;
  city: string;
  countryArea?: string | null;
  postalCode: string;
  countryCode: string;
  phone?: string | null;
};

export type CheckoutLineInput = {
  variantId: string;
  quantity: number;
};

export type FulfillmentLineInput = {
  orderLineId: string;
  quantity: number;
};

export function isActiveWindow(startsAt: Date | null, endsAt: Date | null, now = new Date()) {
  if (startsAt && startsAt > now) {
    return false;
  }

  if (endsAt && endsAt < now) {
    return false;
  }

  return true;
}

export function calculateDiscount(amount: number, rewardType: DiscountValueType, rewardValue: number) {
  if (rewardType === DiscountValueType.PERCENTAGE) {
    return Math.min(amount, Math.round((amount * rewardValue) / 100));
  }

  return Math.min(amount, rewardValue);
}

export function apportionAmount(total: number, bases: number[]) {
  if (total <= 0 || bases.length === 0) {
    return bases.map(() => 0);
  }

  const baseSum = bases.reduce((sum, value) => sum + value, 0);

  if (baseSum <= 0) {
    return bases.map(() => 0);
  }

  const result = bases.map((value, index) => {
    if (index === bases.length - 1) {
      return 0;
    }

    return Math.floor((total * value) / baseSum);
  });

  const allocated = result.reduce((sum, value) => sum + value, 0);
  result[result.length - 1] = total - allocated;

  return result;
}

export function productMatchesRule(
  product: {
    id: string;
    categoryId: string | null;
    collectionLinks: { collectionId: string }[];
  },
  rule: PromotionRule,
) {
  if (rule.productIds?.length && !rule.productIds.includes(product.id)) {
    return false;
  }

  if (rule.categoryIds?.length && (!product.categoryId || !rule.categoryIds.includes(product.categoryId))) {
    return false;
  }

  if (rule.collectionIds?.length) {
    const collectionIds = new Set(product.collectionLinks.map((link) => link.collectionId));
    if (!rule.collectionIds.some((collectionId) => collectionIds.has(collectionId))) {
      return false;
    }
  }

  return true;
}

export function summarizeAddress(address: AddressInput | null) {
  return address ? JSON.stringify(address) : null;
}
