import Link from "next/link";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-12 px-6 py-10 md:px-10 md:py-14">
      <section className="shell-card relative overflow-hidden rounded-[2rem] px-6 py-8 md:px-10 md:py-12">
        <div className="absolute right-0 top-0 h-48 w-48 rounded-full bg-[rgba(29,123,99,0.14)] blur-3xl" />
        <div className="absolute bottom-0 left-0 h-40 w-40 rounded-full bg-[rgba(201,124,52,0.14)] blur-3xl" />
        <div className="relative flex flex-col gap-8">
          <div className="flex flex-col gap-3">
            <span className="eyebrow">Northstar Commerce</span>
            <h1 className="max-w-3xl text-4xl font-semibold tracking-tight md:text-6xl">
              Headless multi-channel commerce built for custom storefronts and serious operations.
            </h1>
            <p className="max-w-2xl text-base leading-7 text-[var(--muted)] md:text-lg">
              Centralize catalog, stock, checkout, orders, promotions, and app integrations behind a GraphQL-first core.
            </p>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row">
            <Link
              href="/admin"
              className="inline-flex items-center justify-center rounded-full bg-[var(--accent)] px-6 py-3 text-sm font-medium text-white transition hover:bg-[var(--accent-strong)]"
            >
              Open Admin
            </Link>
            <Link
              href="/api/graphql"
              className="inline-flex items-center justify-center rounded-full border border-[var(--border)] bg-white/60 px-6 py-3 text-sm font-medium transition hover:bg-white"
            >
              GraphQL Endpoint
            </Link>
          </div>
        </div>
      </section>

      <section className="admin-grid">
        <article className="shell-card rounded-[1.5rem] p-6">
          <p className="eyebrow">Channels</p>
          <h2 className="mt-3 text-2xl font-semibold">Regional control</h2>
          <p className="mt-3 text-sm leading-6 text-[var(--muted)]">
            First-class channel pricing, publication, warehouse assignments, payment methods, and shipping zones.
          </p>
        </article>
        <article className="shell-card rounded-[1.5rem] p-6">
          <p className="eyebrow">Checkout</p>
          <h2 className="mt-3 text-2xl font-semibold">Transactional flows</h2>
          <p className="mt-3 text-sm leading-6 text-[var(--muted)]">
            Server-owned price calculation, inventory reservations, idempotent payments, and safe order creation.
          </p>
        </article>
        <article className="shell-card rounded-[1.5rem] p-6">
          <p className="eyebrow">Extensibility</p>
          <h2 className="mt-3 text-2xl font-semibold">Apps and webhooks</h2>
          <p className="mt-3 text-sm leading-6 text-[var(--muted)]">
            Register app tokens, scope by channel, subscribe to core events, and retry failed deliveries with backoff.
          </p>
        </article>
      </section>
    </main>
  );
}
