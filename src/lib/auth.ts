import { createHash, randomBytes } from "node:crypto";

import bcrypt from "bcryptjs";
import { RoleType } from "@prisma/client";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";

import { env } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { parseJson } from "@/lib/json";
import { prisma } from "@/lib/prisma";
import type { Actor, AppActor, UserActor } from "@/lib/rbac";

const SESSION_COOKIE = "commerce_session";
const encoder = new TextEncoder();

type SessionPayload = {
  sub: string;
  email: string;
  role: RoleType;
  channelAccess: string[];
};

export async function hashPassword(password: string) {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(password: string, hash: string) {
  return bcrypt.compare(password, hash);
}

export function hashAppToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function generateAppToken() {
  return `app_${randomBytes(24).toString("hex")}`;
}

export async function createSessionToken(payload: SessionPayload) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(encoder.encode(env.sessionSecret));
}

async function verifySessionToken(token: string) {
  const result = await jwtVerify<SessionPayload>(token, encoder.encode(env.sessionSecret));
  return result.payload;
}

export async function setSessionCookie(token: string) {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
}

export async function clearSessionCookie() {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE);
}

export async function loginWithPassword(email: string, password: string) {
  const user = await prisma.user.findUnique({
    where: { email: email.toLowerCase() },
  });

  if (!user || !user.isActive) {
    throw new AppError("Invalid email or password.", "INVALID_CREDENTIALS", 401);
  }

  const isValid = await verifyPassword(password, user.passwordHash);

  if (!isValid) {
    throw new AppError("Invalid email or password.", "INVALID_CREDENTIALS", 401);
  }

  const token = await createSessionToken({
    sub: user.id,
    email: user.email,
    role: user.role,
    channelAccess: parseJson<string[]>(user.channelAccess, []),
  });

  return {
    token,
    user,
  };
}

function toUserActor(input: {
  id: string;
  email: string;
  role: RoleType;
  channelAccess: string;
}): UserActor {
  return {
    kind: "user",
    id: input.id,
    email: input.email,
    role: input.role,
    channelAccess: parseJson<string[]>(input.channelAccess, []),
  };
}

function toAppActor(input: {
  id: string;
  name: string;
  scopes: string;
  channelScope: string;
}): AppActor {
  return {
    kind: "app",
    id: input.id,
    name: input.name,
    scopes: parseJson<AppActor["scopes"]>(input.scopes, []),
    channelAccess: parseJson<string[]>(input.channelScope, []),
  };
}

export async function getSessionActor() {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;

  if (!token) {
    return null;
  }

  try {
    const payload = await verifySessionToken(token);
    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        email: true,
        role: true,
        channelAccess: true,
        isActive: true,
      },
    });

    if (!user || !user.isActive) {
      return null;
    }

    return toUserActor(user);
  } catch {
    return null;
  }
}

export async function authenticateRequest(request: Request): Promise<Actor | null> {
  const bearer = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  const appToken = request.headers.get("x-app-token");

  if (appToken) {
    const app = await prisma.app.findFirst({
      where: {
        isActive: true,
        tokenHash: hashAppToken(appToken),
      },
      select: {
        id: true,
        name: true,
        scopes: true,
        channelScope: true,
      },
    });

    return app ? toAppActor(app) : null;
  }

  if (bearer) {
    try {
      const payload = await verifySessionToken(bearer);
      const user = await prisma.user.findUnique({
        where: { id: payload.sub },
        select: {
          id: true,
          email: true,
          role: true,
          channelAccess: true,
          isActive: true,
        },
      });

      if (!user || !user.isActive) {
        return null;
      }

      return toUserActor(user);
    } catch {
      return null;
    }
  }

  const cookieHeader = request.headers.get("cookie");

  if (!cookieHeader) {
    return null;
  }

  const token = cookieHeader
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${SESSION_COOKIE}=`))
    ?.split("=")[1];

  if (!token) {
    return null;
  }

  try {
    const payload = await verifySessionToken(token);
    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        email: true,
        role: true,
        channelAccess: true,
        isActive: true,
      },
    });

    if (!user || !user.isActive) {
      return null;
    }

    return toUserActor(user);
  } catch {
    return null;
  }
}
