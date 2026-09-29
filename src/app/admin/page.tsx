import { AdminShell } from "@/components/admin-shell";
import { StatCard } from "@/components/stat-card";
import { getDashboardSnapshot } from "@/lib/commerce";
import { formatMoney } from "@/lib/format";
import { prisma } from "@/lib/prisma";

export default async function AdminOverviewPage() {
  const [snapshot, recentOrders, recentProducts, channels] = await Promise.all([
    getDashboardSnapshot(),
    prisma.order.findMany({
      orderBy: { createdAt: "desc" },
      take: 5,
      include: { channel: true },
    }),
    prisma.product.findMany({
      orderBy: { createdAt: "desc" },
      take: 5,
      include: { variants: true },
    }),
    prisma.channel.findMany({
      orderBy: { name: "asc" },
      take: 5,
    }),
  ]);

  return (
    <AdminShell
      title="Operations overview"
      description="Monitor the health of your channels, catalog, fulfillment pipeline, and app delivery queue from one place."
    >
      <section className="admin-grid">
        <StatCard label="Channels" value={snapshot.channels} hint="Storefront regions and business units." />
        <StatCard label="Products" value={snapshot.products} hint="Catalog records managed across channels." />
        <StatCard label="Orders" value={snapshot.orders} hint="Confirmed orders in the system." />
        <StatCard label="Webhooks" value={snapshot.pendingWebhooks} hint="Pending or failed deliveries awaiting retry." />
      </section>

      <section className="grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
        <article className="shell-card rounded-[1.5rem] p-6">
          <p className="eyebrow">Recent Orders</p>
          <div className="mt-4 space-y-4">
            {recentOrders.map((order) => (
              <div key={order.id} className="rounded-[1.25rem] border border-[var(--border)] bg-white/70 px-4 py-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-medium">{order.number}</p>
                    <p className="text-sm text-[var(--muted)]">{order.channel.name} • {order.status}</p>
                  </div>
                  <p className="text-sm font-medium">{formatMoney(order.totalAmount, order.currencyCode)}</p>
                </div>
              </div>
            ))}
          </div>
        </article>

        <div className="grid gap-6">
          <article className="shell-card rounded-[1.5rem] p-6">
            <p className="eyebrow">Recent Products</p>
            <div className="mt-4 space-y-3">
              {recentProducts.map((product) => (
                <div key={product.id} className="flex items-center justify-between rounded-[1.25rem] border border-[var(--border)] bg-white/70 px-4 py-3">
                  <div>
                    <p className="font-medium">{product.name}</p>
                    <p className="text-sm text-[var(--muted)]">{product.variants.length} variant(s)</p>
                  </div>
                  <p className="font-mono text-xs uppercase">{product.slug}</p>
                </div>
              ))}
            </div>
          </article>

          <article className="shell-card rounded-[1.5rem] p-6">
            <p className="eyebrow">Channels</p>
            <div className="mt-4 space-y-3">
              {channels.map((channel) => (
                <div key={channel.id} className="flex items-center justify-between rounded-[1.25rem] border border-[var(--border)] bg-white/70 px-4 py-3">
                  <div>
                    <p className="font-medium">{channel.name}</p>
                    <p className="text-sm text-[var(--muted)]">{channel.slug}</p>
                  </div>
                  <p className="font-mono text-xs uppercase">{channel.currencyCode}</p>
                </div>
              ))}
            </div>
          </article>
        </div>
      </section>
    </AdminShell>
  );
}
