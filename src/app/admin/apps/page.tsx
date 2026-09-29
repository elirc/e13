import { createAppAction, createWebhookAction } from "@/app/admin/actions";
import { AdminShell } from "@/components/admin-shell";
import { prisma } from "@/lib/prisma";

export default async function AppsPage() {
  const [channels, apps, webhooks, deliveries] = await Promise.all([
    prisma.channel.findMany({ orderBy: { name: "asc" } }),
    prisma.app.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.webhook.findMany({
      orderBy: { createdAt: "desc" },
      include: { app: true },
    }),
    prisma.webhookDelivery.findMany({
      orderBy: { createdAt: "desc" },
      take: 10,
      include: { webhook: true },
    }),
  ]);

  return (
    <AdminShell
      title="Apps and webhooks"
      description="Register external integrations with scoped tokens, subscribe to domain events, and inspect delivery health."
    >
      <section className="grid gap-6 xl:grid-cols-2">
        <form action={createAppAction} className="shell-card rounded-[1.5rem] p-6">
          <p className="eyebrow">App Registration</p>
          <div className="mt-4 grid gap-4">
            <input name="name" placeholder="OMS connector" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3" />
            <input name="identifier" placeholder="oms-connector" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3 font-mono text-sm" />
            <select name="channelId" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3">
              <option value="">Global app</option>
              {channels.map((channel) => (
                <option key={channel.id} value={channel.id}>{channel.name}</option>
              ))}
            </select>
            <input name="scopes" defaultValue="manage_orders,manage_apps" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3 font-mono text-sm" />
            <input name="channelScope" placeholder="north-america,europe" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3 font-mono text-sm" />
            <button type="submit" className="rounded-full bg-[var(--accent)] px-5 py-3 text-sm font-medium text-white transition hover:bg-[var(--accent-strong)]">
              Register App
            </button>
          </div>
        </form>

        <form action={createWebhookAction} className="shell-card rounded-[1.5rem] p-6">
          <p className="eyebrow">Webhook Subscription</p>
          <div className="mt-4 grid gap-4">
            <select name="appId" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3">
              {apps.map((app) => (
                <option key={app.id} value={app.id}>{app.name}</option>
              ))}
            </select>
            <input name="name" placeholder="ERP order sync" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3" />
            <input name="eventType" defaultValue="ORDER_CREATED" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3 font-mono text-sm" />
            <input name="targetUrl" placeholder="https://example.com/webhooks/orders" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3" />
            <input name="secret" placeholder="shared-secret" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3 font-mono text-sm" />
            <button type="submit" className="rounded-full bg-[var(--accent)] px-5 py-3 text-sm font-medium text-white transition hover:bg-[var(--accent-strong)]">
              Add Webhook
            </button>
          </div>
        </form>
      </section>

      <section className="grid gap-6 lg:grid-cols-3">
        <article className="shell-card rounded-[1.5rem] p-6">
          <p className="eyebrow">Apps</p>
          <div className="mt-4 space-y-3">
            {apps.map((app) => (
              <div key={app.id} className="rounded-[1.25rem] border border-[var(--border)] bg-white/70 px-4 py-4">
                <p className="font-medium">{app.name}</p>
                <p className="font-mono text-xs uppercase text-[var(--muted)]">{app.identifier}</p>
              </div>
            ))}
          </div>
        </article>

        <article className="shell-card rounded-[1.5rem] p-6">
          <p className="eyebrow">Webhooks</p>
          <div className="mt-4 space-y-3">
            {webhooks.map((webhook) => (
              <div key={webhook.id} className="rounded-[1.25rem] border border-[var(--border)] bg-white/70 px-4 py-4">
                <p className="font-medium">{webhook.name}</p>
                <p className="text-sm text-[var(--muted)]">{webhook.app.name} • {webhook.eventType}</p>
              </div>
            ))}
          </div>
        </article>

        <article className="shell-card rounded-[1.5rem] p-6">
          <p className="eyebrow">Delivery Log</p>
          <div className="mt-4 space-y-3">
            {deliveries.map((delivery) => (
              <div key={delivery.id} className="rounded-[1.25rem] border border-[var(--border)] bg-white/70 px-4 py-4">
                <p className="font-medium">{delivery.eventType}</p>
                <p className="text-sm text-[var(--muted)]">{delivery.webhook.name} • {delivery.status} • attempt {delivery.attemptCount}</p>
              </div>
            ))}
          </div>
        </article>
      </section>
    </AdminShell>
  );
}
