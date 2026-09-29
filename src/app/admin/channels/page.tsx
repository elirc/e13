import { assignWarehouseAction, saveChannelAction, saveWarehouseAction } from "@/app/admin/actions";
import { AdminShell } from "@/components/admin-shell";
import { prisma } from "@/lib/prisma";

export default async function ChannelsPage() {
  const [channels, warehouses, links] = await Promise.all([
    prisma.channel.findMany({ orderBy: { name: "asc" } }),
    prisma.warehouse.findMany({ orderBy: { name: "asc" } }),
    prisma.channelWarehouse.findMany({
      include: {
        channel: true,
        warehouse: true,
      },
    }),
  ]);

  return (
    <AdminShell
      title="Channels and warehouse topology"
      description="Control regional settings, assign inventory sources, and wire your fulfillment footprint to each sales channel."
    >
      <section className="grid gap-6 xl:grid-cols-3">
        <form action={saveChannelAction} className="shell-card rounded-[1.5rem] p-6">
          <p className="eyebrow">New Channel</p>
          <div className="mt-4 grid gap-4">
            <input name="name" placeholder="North America" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3" />
            <input name="slug" placeholder="north-america" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3 font-mono text-sm" />
            <div className="grid gap-4 sm:grid-cols-2">
              <input name="currencyCode" defaultValue="USD" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3 font-mono text-sm uppercase" />
              <input name="defaultCountryCode" defaultValue="US" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3 font-mono text-sm uppercase" />
            </div>
            <button type="submit" className="rounded-full bg-[var(--accent)] px-5 py-3 text-sm font-medium text-white transition hover:bg-[var(--accent-strong)]">
              Save Channel
            </button>
          </div>
        </form>

        <form action={saveWarehouseAction} className="shell-card rounded-[1.5rem] p-6">
          <p className="eyebrow">New Warehouse</p>
          <div className="mt-4 grid gap-4">
            <input name="name" placeholder="Los Angeles FC" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3" />
            <input name="slug" placeholder="la-fc" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3 font-mono text-sm" />
            <input name="street1" placeholder="123 Supply Ave" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3" />
            <div className="grid gap-4 sm:grid-cols-2">
              <input name="city" placeholder="Los Angeles" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3" />
              <input name="postalCode" placeholder="90001" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3" />
            </div>
            <input name="countryCode" defaultValue="US" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3 font-mono text-sm uppercase" />
            <button type="submit" className="rounded-full bg-[var(--accent)] px-5 py-3 text-sm font-medium text-white transition hover:bg-[var(--accent-strong)]">
              Save Warehouse
            </button>
          </div>
        </form>

        <form action={assignWarehouseAction} className="shell-card rounded-[1.5rem] p-6">
          <p className="eyebrow">Assign Warehouse</p>
          <div className="mt-4 grid gap-4">
            <select name="channelId" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3">
              {channels.map((channel) => (
                <option key={channel.id} value={channel.id}>{channel.name}</option>
              ))}
            </select>
            <select name="warehouseId" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3">
              {warehouses.map((warehouse) => (
                <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>
              ))}
            </select>
            <button type="submit" className="rounded-full bg-[var(--accent)] px-5 py-3 text-sm font-medium text-white transition hover:bg-[var(--accent-strong)]">
              Link Inventory Source
            </button>
          </div>
        </form>
      </section>

      <section className="grid gap-6 lg:grid-cols-[0.9fr_1.1fr]">
        <article className="shell-card rounded-[1.5rem] p-6">
          <p className="eyebrow">Channels</p>
          <div className="mt-4 space-y-3">
            {channels.map((channel) => (
              <div key={channel.id} className="rounded-[1.25rem] border border-[var(--border)] bg-white/70 px-4 py-4">
                <p className="font-medium">{channel.name}</p>
                <p className="text-sm text-[var(--muted)]">{channel.slug} • {channel.currencyCode} • {channel.defaultCountryCode}</p>
              </div>
            ))}
          </div>
        </article>

        <article className="shell-card rounded-[1.5rem] p-6">
          <p className="eyebrow">Assignments</p>
          <div className="mt-4 space-y-3">
            {links.map((link) => (
              <div key={link.id} className="flex items-center justify-between rounded-[1.25rem] border border-[var(--border)] bg-white/70 px-4 py-4">
                <div>
                  <p className="font-medium">{link.channel.name}</p>
                  <p className="text-sm text-[var(--muted)]">{link.warehouse.name}</p>
                </div>
                <p className="font-mono text-xs uppercase">{link.warehouse.countryCode}</p>
              </div>
            ))}
          </div>
        </article>
      </section>
    </AdminShell>
  );
}
