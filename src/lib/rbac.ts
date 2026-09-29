import { RoleType } from "@prisma/client";

import { AppError } from "@/lib/errors";

export type Permission =
  | "read_dashboard"
  | "manage_channels"
  | "manage_catalog"
  | "manage_inventory"
  | "manage_orders"
  | "manage_customers"
  | "manage_promotions"
  | "manage_apps"
  | "manage_checkouts";

export type UserActor = {
  kind: "user";
  id: string;
  email: string;
  role: RoleType;
  channelAccess: string[];
};

export type AppActor = {
  kind: "app";
  id: string;
  name: string;
  scopes: Permission[];
  channelAccess: string[];
};

export type Actor = UserActor | AppActor;

const rolePermissions: Record<RoleType, Permission[]> = {
  INSTANCE_ADMIN: [
    "read_dashboard",
    "manage_channels",
    "manage_catalog",
    "manage_inventory",
    "manage_orders",
    "manage_customers",
    "manage_promotions",
    "manage_apps",
    "manage_checkouts",
  ],
  CHANNEL_MANAGER: ["read_dashboard", "manage_channels", "manage_catalog", "manage_inventory", "manage_orders", "manage_promotions"],
  CATALOG_MANAGER: ["read_dashboard", "manage_catalog", "manage_inventory"],
  ORDER_MANAGER: ["read_dashboard", "manage_orders", "manage_checkouts"],
  CUSTOMER_SUPPORT: ["read_dashboard", "manage_customers", "manage_orders"],
  CUSTOMER: ["manage_checkouts"],
  APP: [],
};

export function hasPermission(actor: Actor | null | undefined, permission: Permission, channelId?: string | null) {
  if (!actor) {
    return false;
  }

  const permissions =
    actor.kind === "app" ? actor.scopes : rolePermissions[actor.role] ?? [];

  if (!permissions.includes(permission)) {
    return false;
  }

  if (!channelId) {
    return true;
  }

  if (actor.kind === "user" && actor.role === "INSTANCE_ADMIN") {
    return true;
  }

  return actor.channelAccess.length === 0 || actor.channelAccess.includes(channelId);
}

export function assertPermission(actor: Actor | null | undefined, permission: Permission, channelId?: string | null) {
  if (!hasPermission(actor, permission, channelId)) {
    throw new AppError("You do not have permission to perform this action.", "FORBIDDEN", 403);
  }
}
