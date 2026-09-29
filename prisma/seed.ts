import { DiscountValueType, PromotionType, RoleType } from "@prisma/client";

import { hashPassword } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

async function main() {
  const passwordHash = await hashPassword("admin1234");

  const admin = await prisma.user.upsert({
    where: {
      email: "admin@northstar.test",
    },
    update: {
      name: "Northstar Admin",
      passwordHash,
      role: RoleType.INSTANCE_ADMIN,
      channelAccess: "[]",
    },
    create: {
      email: "admin@northstar.test",
      name: "Northstar Admin",
      passwordHash,
      role: RoleType.INSTANCE_ADMIN,
      channelAccess: "[]",
    },
  });

  const taxClass = await prisma.taxClass.upsert({
    where: {
      name: "Standard",
    },
    update: {
      rateBasisPoints: 850,
    },
    create: {
      name: "Standard",
      rateBasisPoints: 850,
    },
  });

  const productType = await prisma.productType.upsert({
    where: {
      slug: "default-merch",
    },
    update: {},
    create: {
      name: "Default Merch",
      slug: "default-merch",
      hasVariants: true,
    },
  });

  const category = await prisma.category.upsert({
    where: {
      slug: "apparel",
    },
    update: {},
    create: {
      name: "Apparel",
      slug: "apparel",
      description: "Merchandise and soft goods.",
    },
  });

  const channel = await prisma.channel.upsert({
    where: {
      slug: "north-america",
    },
    update: {
      name: "North America",
      currencyCode: "USD",
      defaultCountryCode: "US",
    },
    create: {
      slug: "north-america",
      name: "North America",
      currencyCode: "USD",
      defaultCountryCode: "US",
    },
  });

  const warehouse = await prisma.warehouse.upsert({
    where: {
      slug: "la-fc",
    },
    update: {},
    create: {
      slug: "la-fc",
      name: "Los Angeles Fulfillment Center",
      street1: "123 Supply Ave",
      city: "Los Angeles",
      postalCode: "90001",
      countryCode: "US",
    },
  });

  await prisma.channelWarehouse.upsert({
    where: {
      channelId_warehouseId: {
        channelId: channel.id,
        warehouseId: warehouse.id,
      },
    },
    update: {},
    create: {
      channelId: channel.id,
      warehouseId: warehouse.id,
    },
  });

  const shippingZone = await prisma.shippingZone.upsert({
    where: {
      id: "seed-na-zone",
    },
    update: {
      name: "North America Zone",
      countries: JSON.stringify(["US", "CA"]),
    },
    create: {
      id: "seed-na-zone",
      name: "North America Zone",
      countries: JSON.stringify(["US", "CA"]),
    },
  });

  await prisma.channelShippingZone.upsert({
    where: {
      channelId_shippingZoneId: {
        channelId: channel.id,
        shippingZoneId: shippingZone.id,
      },
    },
    update: {},
    create: {
      channelId: channel.id,
      shippingZoneId: shippingZone.id,
    },
  });

  await prisma.shippingMethod.upsert({
    where: {
      id: "seed-standard-ground",
    },
    update: {
      name: "Standard Ground",
      rateAmount: 1299,
    },
    create: {
      id: "seed-standard-ground",
      shippingZoneId: shippingZone.id,
      name: "Standard Ground",
      type: "PRICE",
      rateAmount: 1299,
      minSubtotalAmount: 0,
    },
  });

  const product = await prisma.product.upsert({
    where: {
      slug: "northstar-hoodie",
    },
    update: {
      name: "Northstar Hoodie",
      description: "Heavyweight fleece hoodie for regional storefront launches.",
      productTypeId: productType.id,
      categoryId: category.id,
      taxClassId: taxClass.id,
      weightGrams: 680,
    },
    create: {
      slug: "northstar-hoodie",
      name: "Northstar Hoodie",
      description: "Heavyweight fleece hoodie for regional storefront launches.",
      productTypeId: productType.id,
      categoryId: category.id,
      taxClassId: taxClass.id,
      weightGrams: 680,
    },
  });

  const variant = await prisma.productVariant.upsert({
    where: {
      sku: "NS-HOODIE-BLK-M",
    },
    update: {
      productId: product.id,
      name: "Black / Medium",
      requiresShipping: true,
      trackInventory: true,
    },
    create: {
      productId: product.id,
      sku: "NS-HOODIE-BLK-M",
      name: "Black / Medium",
      requiresShipping: true,
      trackInventory: true,
    },
  });

  await prisma.productChannelListing.upsert({
    where: {
      productId_channelId: {
        productId: product.id,
        channelId: channel.id,
      },
    },
    update: {
      isPublished: true,
      visibleInListings: true,
      publishedAt: new Date(),
    },
    create: {
      productId: product.id,
      channelId: channel.id,
      isPublished: true,
      visibleInListings: true,
      publishedAt: new Date(),
    },
  });

  await prisma.variantChannelListing.upsert({
    where: {
      variantId_channelId: {
        variantId: variant.id,
        channelId: channel.id,
      },
    },
    update: {
      currencyCode: "USD",
      priceAmount: 6800,
      compareAtAmount: 8200,
      isAvailableForPurchase: true,
    },
    create: {
      variantId: variant.id,
      channelId: channel.id,
      currencyCode: "USD",
      priceAmount: 6800,
      compareAtAmount: 8200,
      isAvailableForPurchase: true,
    },
  });

  await prisma.stock.upsert({
    where: {
      variantId_warehouseId: {
        variantId: variant.id,
        warehouseId: warehouse.id,
      },
    },
    update: {
      quantity: 40,
      allocated: 0,
      reserved: 0,
    },
    create: {
      variantId: variant.id,
      warehouseId: warehouse.id,
      quantity: 40,
    },
  });

  await prisma.customer.upsert({
    where: {
      email: "customer@northstar.test",
    },
    update: {
      firstName: "Avery",
      lastName: "Stone",
      marketingConsent: true,
    },
    create: {
      email: "customer@northstar.test",
      firstName: "Avery",
      lastName: "Stone",
      marketingConsent: true,
      tags: JSON.stringify(["vip", "launch"]),
    },
  });

  await prisma.promotion.upsert({
    where: {
      id: "seed-order-promo",
    },
    update: {
      name: "Launch 10",
      channelId: channel.id,
      type: PromotionType.ORDER,
      rewardType: DiscountValueType.PERCENTAGE,
      rewardValue: 10,
      rules: JSON.stringify({ minSubtotalAmount: 5000 }),
    },
    create: {
      id: "seed-order-promo",
      name: "Launch 10",
      channelId: channel.id,
      type: PromotionType.ORDER,
      rewardType: DiscountValueType.PERCENTAGE,
      rewardValue: 10,
      rules: JSON.stringify({ minSubtotalAmount: 5000 }),
    },
  });

  await prisma.voucher.upsert({
    where: {
      code: "WELCOME10",
    },
    update: {
      channelId: channel.id,
      rewardType: DiscountValueType.PERCENTAGE,
      rewardValue: 10,
      minSubtotalAmount: 4000,
    },
    create: {
      code: "WELCOME10",
      channelId: channel.id,
      rewardType: DiscountValueType.PERCENTAGE,
      rewardValue: 10,
      minSubtotalAmount: 4000,
    },
  });

  const page = await prisma.page.upsert({
    where: {
      slug: "about",
    },
    update: {
      title: "About Northstar",
      body: "Composable commerce infrastructure for teams shipping fast across channels.",
      isPublished: true,
    },
    create: {
      slug: "about",
      title: "About Northstar",
      body: "Composable commerce infrastructure for teams shipping fast across channels.",
      isPublished: true,
    },
  });

  const menu = await prisma.menu.upsert({
    where: {
      slug: "main-menu",
    },
    update: {
      name: "Main Menu",
    },
    create: {
      slug: "main-menu",
      name: "Main Menu",
    },
  });

  await prisma.menuItem.upsert({
    where: {
      id: "seed-menu-item-about",
    },
    update: {
      menuId: menu.id,
      pageId: page.id,
      label: "About",
      sortOrder: 1,
    },
    create: {
      id: "seed-menu-item-about",
      menuId: menu.id,
      pageId: page.id,
      label: "About",
      sortOrder: 1,
    },
  });

  console.log("Seed complete");
  console.log(`Admin: ${admin.email} / admin1234`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
