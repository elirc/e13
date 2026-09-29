import { createPromotionAction, createVoucherAction } from "@/app/admin/actions";
import { AdminShell } from "@/components/admin-shell";
import { prisma } from "@/lib/prisma";

export default async function PromotionsPage() {
  const [channels, promotions, vouchers] = await Promise.all([
    prisma.channel.findMany({ orderBy: { name: "asc" } }),
    prisma.promotion.findMany({
      orderBy: { createdAt: "desc" },
      include: { channel: true },
    }),
    prisma.voucher.findMany({
      orderBy: { createdAt: "desc" },
      include: { channel: true },
    }),
  ]);

  return (
    <AdminShell
      title="Promotions and vouchers"
      description="Create explainable catalog and order discounts, then layer channel-specific voucher programs on top."
    >
      <section className="grid gap-6 xl:grid-cols-2">
        <form action={createPromotionAction} className="shell-card rounded-[1.5rem] p-6">
          <p className="eyebrow">Promotion</p>
          <div className="mt-4 grid gap-4">
            <select name="channelId" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3">
              {channels.map((channel) => (
                <option key={channel.id} value={channel.id}>{channel.name}</option>
              ))}
            </select>
            <input name="name" placeholder="Spring launch" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3" />
            <div className="grid gap-4 sm:grid-cols-2">
              <select name="type" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3">
                <option value="CATALOG">Catalog</option>
                <option value="ORDER">Order</option>
              </select>
              <select name="rewardType" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3">
                <option value="PERCENTAGE">Percentage</option>
                <option value="FIXED">Fixed</option>
              </select>
            </div>
            <input name="rewardValue" placeholder="15 or 1500" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3" />
            <input name="minSubtotalAmount" placeholder="Optional order threshold in cents" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3" />
            <button type="submit" className="rounded-full bg-[var(--accent)] px-5 py-3 text-sm font-medium text-white transition hover:bg-[var(--accent-strong)]">
              Create Promotion
            </button>
          </div>
        </form>

        <form action={createVoucherAction} className="shell-card rounded-[1.5rem] p-6">
          <p className="eyebrow">Voucher</p>
          <div className="mt-4 grid gap-4">
            <select name="channelId" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3">
              {channels.map((channel) => (
                <option key={channel.id} value={channel.id}>{channel.name}</option>
              ))}
            </select>
            <input name="code" placeholder="WELCOME10" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3 font-mono text-sm uppercase" />
            <div className="grid gap-4 sm:grid-cols-2">
              <select name="rewardType" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3">
                <option value="PERCENTAGE">Percentage</option>
                <option value="FIXED">Fixed</option>
              </select>
              <input name="rewardValue" placeholder="10 or 1000" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3" />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <input name="minSubtotalAmount" placeholder="Min subtotal" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3" />
              <input name="usageLimit" placeholder="Usage limit" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3" />
            </div>
            <button type="submit" className="rounded-full bg-[var(--accent)] px-5 py-3 text-sm font-medium text-white transition hover:bg-[var(--accent-strong)]">
              Create Voucher
            </button>
          </div>
        </form>
      </section>

      <section className="grid gap-6 lg:grid-cols-2">
        <article className="shell-card rounded-[1.5rem] p-6">
          <p className="eyebrow">Promotions</p>
          <div className="mt-4 space-y-3">
            {promotions.map((promotion) => (
              <div key={promotion.id} className="rounded-[1.25rem] border border-[var(--border)] bg-white/70 px-4 py-4">
                <p className="font-medium">{promotion.name}</p>
                <p className="text-sm text-[var(--muted)]">{promotion.channel.name} • {promotion.type} • {promotion.rewardType} {promotion.rewardValue}</p>
              </div>
            ))}
          </div>
        </article>

        <article className="shell-card rounded-[1.5rem] p-6">
          <p className="eyebrow">Vouchers</p>
          <div className="mt-4 space-y-3">
            {vouchers.map((voucher) => (
              <div key={voucher.id} className="rounded-[1.25rem] border border-[var(--border)] bg-white/70 px-4 py-4">
                <p className="font-medium">{voucher.code}</p>
                <p className="text-sm text-[var(--muted)]">{voucher.channel.name} • {voucher.rewardType} {voucher.rewardValue} • used {voucher.usedCount}</p>
              </div>
            ))}
          </div>
        </article>
      </section>
    </AdminShell>
  );
}
