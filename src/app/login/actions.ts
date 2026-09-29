"use server";

import { redirect } from "next/navigation";

import { loginWithPassword, setSessionCookie } from "@/lib/auth";
import { assertRateLimit } from "@/lib/rate-limit";

export async function loginAction(formData: FormData) {
  const email = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");

  try {
    assertRateLimit(`login:form:${email.toLowerCase()}`, 10, 60_000);
    const { token } = await loginWithPassword(email, password);
    await setSessionCookie(token);
    redirect("/admin");
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to sign in.";
    redirect(`/login?error=${encodeURIComponent(message)}`);
  }
}
