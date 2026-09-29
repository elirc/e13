import Link from "next/link";
import { redirect } from "next/navigation";

import { clearSessionCookie, getSessionActor } from "@/lib/auth";
import { hasPermission } from "@/lib/rbac";

async function logoutAction() {
  "use server";
  await clearSessionCookie();
  redirect("/login");
}

export default async function AdminLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const actor = await getSessionActor();

  if (!actor || !hasPermission(actor, "read_dashboard")) {
    redirect("/login");
  }

  return (
    <div className="min-h-full">
      <div className="mx-auto flex w-full max-w-7xl items-center justify-between px-6 pt-6 text-sm text-[var(--muted)] md:px-10">
        <Link href="/" className="font-medium text-[var(--foreground)]">
          Northstar Commerce
        </Link>
        <form action={logoutAction}>
          <button type="submit" className="rounded-full border border-[var(--border)] bg-white/70 px-4 py-2 transition hover:bg-white">
            Sign out
          </button>
        </form>
      </div>
      {children}
    </div>
  );
}
