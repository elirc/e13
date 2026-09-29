import Link from "next/link";

import { loginAction } from "@/app/login/actions";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const params = await searchParams;

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 items-center px-6 py-10 md:px-10">
      <div className="grid w-full gap-6 md:grid-cols-[1.2fr_0.8fr]">
        <section className="shell-card rounded-[2rem] p-8 md:p-10">
          <p className="eyebrow">Northstar Commerce</p>
          <h1 className="mt-3 text-4xl font-semibold tracking-tight">Sign in to the operations dashboard.</h1>
          <p className="mt-4 max-w-xl text-sm leading-7 text-[var(--muted)]">
            Use the seeded admin account to manage channels, catalog, stock, promotions, orders, and app integrations.
          </p>
          <div className="mt-8 grid gap-4 md:grid-cols-2">
            <div className="rounded-[1.25rem] border border-[var(--border)] bg-white/70 p-5">
              <p className="eyebrow">API</p>
              <p className="mt-2 text-lg font-medium">GraphQL-first backend</p>
            </div>
            <div className="rounded-[1.25rem] border border-[var(--border)] bg-white/70 p-5">
              <p className="eyebrow">Stores</p>
              <p className="mt-2 text-lg font-medium">Multi-channel catalog and checkout</p>
            </div>
          </div>
        </section>

        <section className="shell-card rounded-[2rem] p-8">
          <h2 className="text-2xl font-semibold">Staff Sign In</h2>
          <form action={loginAction} className="mt-6 flex flex-col gap-4">
            <label className="flex flex-col gap-2 text-sm">
              Email
              <input
                name="email"
                type="email"
                defaultValue="admin@northstar.test"
                className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3 outline-none"
              />
            </label>
            <label className="flex flex-col gap-2 text-sm">
              Password
              <input
                name="password"
                type="password"
                defaultValue="admin1234"
                className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3 outline-none"
              />
            </label>
            {params.error ? <p className="rounded-2xl bg-red-50 px-4 py-3 text-sm text-red-700">{params.error}</p> : null}
            <button
              type="submit"
              className="rounded-full bg-[var(--accent)] px-5 py-3 text-sm font-medium text-white transition hover:bg-[var(--accent-strong)]"
            >
              Sign In
            </button>
          </form>
          <p className="mt-6 text-sm text-[var(--muted)]">
            Or explore the API directly at <Link href="/api/graphql" className="underline">`/api/graphql`</Link>.
          </p>
        </section>
      </div>
    </main>
  );
}
