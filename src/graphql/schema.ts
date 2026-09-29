import { DiscountValueType, PromotionType } from "@prisma/client";
import { makeExecutableSchema } from "@graphql-tools/schema";
import { GraphQLJSON } from "graphql-scalars";

import { loginWithPassword } from "@/lib/auth";
import {
  adjustStock,
  applyVoucher,
  assignWarehouseToChannel,
  cancelOrder,
  completeCheckout,
  createAppRegistration,
  createCheckout,
  createDummyPayment,
  createFulfillment,
  createPromotion,
  createVoucher,
  createWebhookRegistration,
  getAvailableShippingMethods,
  getCheckoutByToken,
  getDashboardSnapshot,
  listCustomers,
  listOrders,
  listProducts,
  processPendingWebhookDeliveries,
  publishVariantInChannel,
  refundOrder,
  selectCheckoutShippingMethod,
  setCheckoutAddresses,
  setCheckoutEmail,
  setCheckoutLine,
  upsertChannel,
  upsertProduct,
  upsertWarehouse,
} from "@/lib/commerce";
import { AppError } from "@/lib/errors";
import { decodeCursor, encodeCursor } from "@/lib/format";
import { parseJson } from "@/lib/json";
import { prisma } from "@/lib/prisma";
import { assertRateLimit } from "@/lib/rate-limit";
import { assertPermission, type Actor } from "@/lib/rbac";

export type GraphQLContext = {
  actor: Actor | null;
  request: Request;
  requestId: string;
};

const typeDefs = /* GraphQL */ `
  scalar JSON

  type PageInfo {
    endCursor: String
    hasNextPage: Boolean!
  }

  type AuthPayload {
    token: String!
    user: User!
  }

  type User {
    id: ID!
    email: String!
    name: String!
    role: String!
    channelAccess: [String!]!
  }

  type DashboardSnapshot {
    channels: Int!
    products: Int!
    variants: Int!
    orders: Int!
    customers: Int!
    pendingWebhooks: Int!
  }

  type Channel {
    id: ID!
    slug: String!
    name: String!
    currencyCode: String!
    defaultCountryCode: String!
    isActive: Boolean!
  }

  type Warehouse {
    id: ID!
    slug: String!
    name: String!
    city: String!
    countryCode: String!
  }

  type Category {
    id: ID!
    name: String!
    slug: String!
  }

  type ProductChannelListing {
    id: ID!
    channel: Channel!
    isPublished: Boolean!
    visibleInListings: Boolean!
  }

  type VariantChannelListing {
    id: ID!
    channel: Channel!
    currencyCode: String!
    priceAmount: Int!
    compareAtAmount: Int
    isAvailableForPurchase: Boolean!
  }

  type ProductVariant {
    id: ID!
    sku: String!
    name: String!
    requiresShipping: Boolean!
    trackInventory: Boolean!
    channelListings: [VariantChannelListing!]!
  }

  type Product {
    id: ID!
    name: String!
    slug: String!
    description: String
    category: Category
    variants: [ProductVariant!]!
    channelListings: [ProductChannelListing!]!
  }

  type ProductEdge {
    cursor: String!
    node: Product!
  }

  type ProductConnection {
    edges: [ProductEdge!]!
    pageInfo: PageInfo!
  }

  type Address {
    id: ID!
    firstName: String!
    lastName: String!
    companyName: String
    street1: String!
    street2: String
    city: String!
    countryArea: String
    postalCode: String!
    countryCode: String!
    phone: String
  }

  type ShippingMethod {
    id: ID!
    name: String!
    type: String!
    rateAmount: Int!
  }

  type Payment {
    id: ID!
    gateway: String!
    status: String!
    currencyCode: String!
    amountAuthorized: Int!
    amountCaptured: Int!
  }

  type CheckoutLine {
    id: ID!
    quantity: Int!
    unitPriceAmount: Int!
    lineTotalAmount: Int!
    variant: ProductVariant!
  }

  type Checkout {
    id: ID!
    token: String!
    email: String!
    status: String!
    currencyCode: String!
    subtotalAmount: Int!
    discountAmount: Int!
    shippingAmount: Int!
    taxAmount: Int!
    totalAmount: Int!
    lines: [CheckoutLine!]!
    shippingAddress: Address
    billingAddress: Address
    shippingMethod: ShippingMethod
    availableShippingMethods: [ShippingMethod!]!
    payments: [Payment!]!
  }

  type FulfillmentLine {
    id: ID!
    quantity: Int!
    orderLineId: String!
  }

  type Fulfillment {
    id: ID!
    status: String!
    trackingNumber: String
    warehouse: Warehouse!
    lines: [FulfillmentLine!]!
  }

  type Refund {
    id: ID!
    amount: Int!
    reason: String
    status: String!
  }

  type OrderLine {
    id: ID!
    productName: String!
    variantName: String!
    sku: String!
    quantity: Int!
    quantityFulfilled: Int!
    quantityRefunded: Int!
    unitPriceAmount: Int!
    lineTotalAmount: Int!
  }

  type Order {
    id: ID!
    number: String!
    status: String!
    paymentStatus: String!
    currencyCode: String!
    subtotalAmount: Int!
    discountAmount: Int!
    shippingAmount: Int!
    taxAmount: Int!
    totalAmount: Int!
    email: String!
    lines: [OrderLine!]!
    fulfillments: [Fulfillment!]!
    payments: [Payment!]!
    refunds: [Refund!]!
    createdAt: String!
    channel: Channel!
  }

  type OrderEdge {
    cursor: String!
    node: Order!
  }

  type OrderConnection {
    edges: [OrderEdge!]!
    pageInfo: PageInfo!
  }

  type Customer {
    id: ID!
    email: String!
    firstName: String!
    lastName: String!
    marketingConsent: Boolean!
    tags: [String!]!
    orderCount: Int!
    addresses: [Address!]!
  }

  type CustomerEdge {
    cursor: String!
    node: Customer!
  }

  type CustomerConnection {
    edges: [CustomerEdge!]!
    pageInfo: PageInfo!
  }

  type App {
    id: ID!
    name: String!
    identifier: String!
    scopes: [String!]!
    channelScope: [String!]!
    isActive: Boolean!
  }

  type Webhook {
    id: ID!
    name: String!
    eventType: String!
    targetUrl: String!
    isActive: Boolean!
  }

  type WebhookDeliveryResult {
    id: ID!
    ok: Boolean!
    status: Int!
  }

  type AppRegistration {
    app: App!
    token: String!
  }

  input AddressInput {
    firstName: String!
    lastName: String!
    companyName: String
    street1: String!
    street2: String
    city: String!
    countryArea: String
    postalCode: String!
    countryCode: String!
    phone: String
  }

  input ChannelInput {
    id: ID
    slug: String!
    name: String!
    currencyCode: String!
    defaultCountryCode: String!
  }

  input WarehouseInput {
    id: ID
    slug: String!
    name: String!
    street1: String!
    city: String!
    postalCode: String!
    countryCode: String!
  }

  input VariantInput {
    id: ID
    sku: String!
    name: String!
    requiresShipping: Boolean
    trackInventory: Boolean
  }

  input ProductInput {
    id: ID
    productTypeId: ID!
    categoryId: ID
    taxClassId: ID
    name: String!
    slug: String!
    description: String
    variant: VariantInput!
  }

  input PromotionRuleInput {
    productIds: [ID!]
    categoryIds: [ID!]
    collectionIds: [ID!]
    minSubtotalAmount: Int
  }

  input FulfillmentLineInput {
    orderLineId: ID!
    quantity: Int!
  }

  type Query {
    me: User
    dashboardSnapshot: DashboardSnapshot!
    channels: [Channel!]!
    warehouses: [Warehouse!]!
    products(first: Int = 20, after: String): ProductConnection!
    orders(first: Int = 20, after: String): OrderConnection!
    customers(first: Int = 20, after: String): CustomerConnection!
    checkout(token: String!): Checkout!
    apps: [App!]!
    webhooks: [Webhook!]!
  }

  type Mutation {
    login(email: String!, password: String!): AuthPayload!
    channelUpsert(input: ChannelInput!): Channel!
    warehouseUpsert(input: WarehouseInput!): Warehouse!
    assignWarehouseToChannel(channelId: ID!, warehouseId: ID!): Boolean!
    productUpsert(input: ProductInput!): Product!
    publishVariantInChannel(productId: ID!, variantId: ID!, channelId: ID!, priceAmount: Int!, compareAtAmount: Int): ProductVariant!
    adjustStock(variantId: ID!, warehouseId: ID!, quantityDelta: Int!, note: String): JSON!
    createCheckout(channelSlug: String!, email: String!): Checkout!
    setCheckoutEmail(token: String!, email: String!): Checkout!
    setCheckoutLine(token: String!, variantId: ID!, quantity: Int!): Checkout!
    setCheckoutAddresses(token: String!, shippingAddress: AddressInput, billingAddress: AddressInput!): Checkout!
    selectCheckoutShippingMethod(token: String!, shippingMethodId: ID!): Checkout!
    applyVoucher(token: String!, voucherCode: String): Checkout!
    createPayment(token: String!, idempotencyKey: String!): Payment!
    completeCheckout(token: String!, idempotencyKey: String!): Order!
    createFulfillment(orderId: ID!, warehouseId: ID!, lines: [FulfillmentLineInput!]!): Order!
    cancelOrder(orderId: ID!): Order!
    refundOrder(orderId: ID!, amount: Int!, reason: String, idempotencyKey: String!): Order!
    createPromotion(channelId: ID!, name: String!, type: String!, rewardType: String!, rewardValue: Int!, rules: PromotionRuleInput): JSON!
    createVoucher(channelId: ID!, code: String!, rewardType: String!, rewardValue: Int!, minSubtotalAmount: Int, usageLimit: Int): JSON!
    createApp(channelId: ID, name: String!, identifier: String!, scopes: [String!]!, channelScope: [String!]): AppRegistration!
    createWebhook(appId: ID!, name: String!, eventType: String!, targetUrl: String!, secret: String!): Webhook!
    processWebhookDeliveries: [WebhookDeliveryResult!]!
  }
`;

function requireActor(actor: Actor | null) {
  if (!actor) {
    throw new AppError("Authentication required.", "UNAUTHORIZED", 401);
  }
  return actor;
}

const resolvers = {
  JSON: GraphQLJSON,
  Query: {
    me: async (_parent: unknown, _args: unknown, context: GraphQLContext) => {
      const actor = context.actor;
      if (!actor || actor.kind !== "user") {
        return null;
      }

      return prisma.user.findUnique({
        where: {
          id: actor.id,
        },
      });
    },
    dashboardSnapshot: async (_parent: unknown, _args: unknown, context: GraphQLContext) => {
      assertPermission(requireActor(context.actor), "read_dashboard");
      return getDashboardSnapshot();
    },
    channels: async (_parent: unknown, _args: unknown, context: GraphQLContext) => {
      assertPermission(requireActor(context.actor), "read_dashboard");
      return prisma.channel.findMany({
        orderBy: {
          name: "asc",
        },
      });
    },
    warehouses: async (_parent: unknown, _args: unknown, context: GraphQLContext) => {
      assertPermission(requireActor(context.actor), "read_dashboard");
      return prisma.warehouse.findMany({
        orderBy: {
          name: "asc",
        },
      });
    },
    products: async (_parent: unknown, args: { first: number; after?: string | null }, context: GraphQLContext) => {
      assertPermission(requireActor(context.actor), "read_dashboard");
      const connection = await listProducts(args.first, decodeCursor(args.after));
      return {
        edges: connection.items.map((item) => ({
          cursor: encodeCursor(item.id),
          node: item,
        })),
        pageInfo: {
          endCursor: connection.endCursor ? encodeCursor(connection.endCursor) : null,
          hasNextPage: connection.hasNextPage,
        },
      };
    },
    orders: async (_parent: unknown, args: { first: number; after?: string | null }, context: GraphQLContext) => {
      assertPermission(requireActor(context.actor), "read_dashboard");
      const connection = await listOrders(args.first, decodeCursor(args.after));
      return {
        edges: connection.items.map((item) => ({
          cursor: encodeCursor(item.id),
          node: item,
        })),
        pageInfo: {
          endCursor: connection.endCursor ? encodeCursor(connection.endCursor) : null,
          hasNextPage: connection.hasNextPage,
        },
      };
    },
    customers: async (_parent: unknown, args: { first: number; after?: string | null }, context: GraphQLContext) => {
      assertPermission(requireActor(context.actor), "manage_customers");
      const connection = await listCustomers(args.first, decodeCursor(args.after));
      return {
        edges: connection.items.map((item) => ({
          cursor: encodeCursor(item.id),
          node: item,
        })),
        pageInfo: {
          endCursor: connection.endCursor ? encodeCursor(connection.endCursor) : null,
          hasNextPage: connection.hasNextPage,
        },
      };
    },
    checkout: async (_parent: unknown, args: { token: string }) => getCheckoutByToken(args.token),
    apps: async (_parent: unknown, _args: unknown, context: GraphQLContext) => {
      assertPermission(requireActor(context.actor), "manage_apps");
      return prisma.app.findMany({
        orderBy: {
          createdAt: "desc",
        },
      });
    },
    webhooks: async (_parent: unknown, _args: unknown, context: GraphQLContext) => {
      assertPermission(requireActor(context.actor), "manage_apps");
      return prisma.webhook.findMany({
        orderBy: {
          createdAt: "desc",
        },
      });
    },
  },
  Mutation: {
    login: async (_parent: unknown, args: { email: string; password: string }, context: GraphQLContext) => {
      const ip = context.request.headers.get("x-forwarded-for") ?? "local";
      assertRateLimit(`login:${ip}`, 10, 60_000);
      return loginWithPassword(args.email, args.password);
    },
    channelUpsert: async (_parent: unknown, args: { input: { id?: string; slug: string; name: string; currencyCode: string; defaultCountryCode: string } }, context: GraphQLContext) => {
      assertPermission(requireActor(context.actor), "manage_channels");
      return upsertChannel(args.input);
    },
    warehouseUpsert: async (_parent: unknown, args: { input: { id?: string; slug: string; name: string; street1: string; city: string; postalCode: string; countryCode: string } }, context: GraphQLContext) => {
      assertPermission(requireActor(context.actor), "manage_inventory");
      return upsertWarehouse(args.input);
    },
    assignWarehouseToChannel: async (_parent: unknown, args: { channelId: string; warehouseId: string }, context: GraphQLContext) => {
      assertPermission(requireActor(context.actor), "manage_channels", args.channelId);
      await assignWarehouseToChannel(args.channelId, args.warehouseId);
      return true;
    },
    productUpsert: async (_parent: unknown, args: { input: Parameters<typeof upsertProduct>[0] }, context: GraphQLContext) => {
      assertPermission(requireActor(context.actor), "manage_catalog");
      return upsertProduct(args.input);
    },
    publishVariantInChannel: async (_parent: unknown, args: { productId: string; variantId: string; channelId: string; priceAmount: number; compareAtAmount?: number | null }, context: GraphQLContext) => {
      assertPermission(requireActor(context.actor), "manage_catalog", args.channelId);
      await publishVariantInChannel(args);
      return prisma.productVariant.findUniqueOrThrow({
        where: { id: args.variantId },
        include: {
          channelListings: {
            include: {
              channel: true,
            },
          },
        },
      });
    },
    adjustStock: async (_parent: unknown, args: { variantId: string; warehouseId: string; quantityDelta: number; note?: string | null }, context: GraphQLContext) => {
      const actor = requireActor(context.actor);
      assertPermission(actor, "manage_inventory");
      return adjustStock({
        ...args,
        actorUserId: actor.kind === "user" ? actor.id : undefined,
      });
    },
    createCheckout: async (_parent: unknown, args: { channelSlug: string; email: string }, context: GraphQLContext) => {
      const ip = context.request.headers.get("x-forwarded-for") ?? "local";
      assertRateLimit(`checkout:create:${ip}`, 30, 60_000);
      return createCheckout(args);
    },
    setCheckoutEmail: async (_parent: unknown, args: { token: string; email: string }) => setCheckoutEmail(args.token, args.email),
    setCheckoutLine: async (_parent: unknown, args: { token: string; variantId: string; quantity: number }, context: GraphQLContext) => {
      const ip = context.request.headers.get("x-forwarded-for") ?? "local";
      assertRateLimit(`checkout:line:${ip}`, 120, 60_000);
      return setCheckoutLine(args.token, { variantId: args.variantId, quantity: args.quantity });
    },
    setCheckoutAddresses: async (_parent: unknown, args: { token: string; shippingAddress?: Parameters<typeof setCheckoutAddresses>[1] | null; billingAddress: Parameters<typeof setCheckoutAddresses>[2] }) =>
      setCheckoutAddresses(args.token, args.shippingAddress ?? null, args.billingAddress),
    selectCheckoutShippingMethod: async (_parent: unknown, args: { token: string; shippingMethodId: string }) => selectCheckoutShippingMethod(args.token, args.shippingMethodId),
    applyVoucher: async (_parent: unknown, args: { token: string; voucherCode?: string | null }) => applyVoucher(args.token, args.voucherCode ?? null),
    createPayment: async (_parent: unknown, args: { token: string; idempotencyKey: string }, context: GraphQLContext) => {
      const ip = context.request.headers.get("x-forwarded-for") ?? "local";
      assertRateLimit(`checkout:payment:${ip}`, 30, 60_000);
      return createDummyPayment(args.token, args.idempotencyKey);
    },
    completeCheckout: async (_parent: unknown, args: { token: string; idempotencyKey: string }, context: GraphQLContext) => {
      const ip = context.request.headers.get("x-forwarded-for") ?? "local";
      assertRateLimit(`checkout:complete:${ip}`, 20, 60_000);
      return completeCheckout(args.token, args.idempotencyKey);
    },
    createFulfillment: async (_parent: unknown, args: { orderId: string; warehouseId: string; lines: Array<{ orderLineId: string; quantity: number }> }, context: GraphQLContext) =>
      createFulfillment(args.orderId, args.warehouseId, args.lines, context.actor),
    cancelOrder: async (_parent: unknown, args: { orderId: string }, context: GraphQLContext) => cancelOrder(args.orderId, context.actor),
    refundOrder: async (_parent: unknown, args: { orderId: string; amount: number; reason?: string | null; idempotencyKey: string }, context: GraphQLContext) =>
      refundOrder(args.orderId, args.amount, args.reason ?? null, args.idempotencyKey, context.actor),
    createPromotion: async (_parent: unknown, args: { channelId: string; name: string; type: string; rewardType: string; rewardValue: number; rules?: Record<string, unknown> | null }, context: GraphQLContext) => {
      assertPermission(requireActor(context.actor), "manage_promotions", args.channelId);
      return createPromotion({
        channelId: args.channelId,
        name: args.name,
        type: PromotionType[args.type as keyof typeof PromotionType],
        rewardType: DiscountValueType[args.rewardType as keyof typeof DiscountValueType],
        rewardValue: args.rewardValue,
        rules: args.rules ?? {},
      });
    },
    createVoucher: async (_parent: unknown, args: { channelId: string; code: string; rewardType: string; rewardValue: number; minSubtotalAmount?: number | null; usageLimit?: number | null }, context: GraphQLContext) => {
      assertPermission(requireActor(context.actor), "manage_promotions", args.channelId);
      return createVoucher({
        channelId: args.channelId,
        code: args.code,
        rewardType: DiscountValueType[args.rewardType as keyof typeof DiscountValueType],
        rewardValue: args.rewardValue,
        minSubtotalAmount: args.minSubtotalAmount ?? null,
        usageLimit: args.usageLimit ?? null,
      });
    },
    createApp: async (_parent: unknown, args: { channelId?: string | null; name: string; identifier: string; scopes: string[]; channelScope?: string[] | null }, context: GraphQLContext) => {
      assertPermission(requireActor(context.actor), "manage_apps", args.channelId ?? undefined);
      return createAppRegistration({
        channelId: args.channelId ?? null,
        name: args.name,
        identifier: args.identifier,
        scopes: args.scopes,
        channelScope: args.channelScope ?? [],
      });
    },
    createWebhook: async (_parent: unknown, args: { appId: string; name: string; eventType: string; targetUrl: string; secret: string }, context: GraphQLContext) => {
      assertPermission(requireActor(context.actor), "manage_apps");
      return createWebhookRegistration(args);
    },
    processWebhookDeliveries: async (_parent: unknown, _args: unknown, context: GraphQLContext) => {
      assertPermission(requireActor(context.actor), "manage_apps");
      return processPendingWebhookDeliveries();
    },
  },
  User: {
    role: (user: { role: string }) => user.role,
    channelAccess: (user: { channelAccess: string }) => parseJson<string[]>(user.channelAccess, []),
  },
  ProductVariant: {
    channelListings: (variant: { id: string }) =>
      prisma.variantChannelListing.findMany({
        where: {
          variantId: variant.id,
        },
        include: {
          channel: true,
        },
      }),
  },
  Checkout: {
    availableShippingMethods: (checkout: { token: string }) => getAvailableShippingMethods(checkout.token),
  },
  Customer: {
    tags: (customer: { tags: string }) => parseJson<string[]>(customer.tags, []),
    orderCount: (customer: { orders?: unknown[]; id: string }) =>
      Array.isArray(customer.orders) ? customer.orders.length : prisma.order.count({ where: { customerId: customer.id } }),
  },
  App: {
    scopes: (app: { scopes: string }) => parseJson<string[]>(app.scopes, []),
    channelScope: (app: { channelScope: string }) => parseJson<string[]>(app.channelScope, []),
  },
};

export const schema = makeExecutableSchema({
  typeDefs,
  resolvers,
});
