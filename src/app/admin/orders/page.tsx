import { cancelOrderAction, fulfillOrderAction, refundOrderAction } from "@/app/admin/actions";
import { AdminShell } from "@/components/admin-shell";
import { formatMoney } from "@/lib/format";
import { prisma } from "@/lib/prisma";

export default async function OrdersPage() {
  const [orders, warehouses] = await Promise.all([
    prisma.order.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        lines: true,
        channel: true,
        payments: true,
        refunds: true,
        fulfillments: {
          include: {
            warehouse: true,
          },
        },
      },
    }),
    prisma.warehouse.findMany({
      orderBy: { name: "asc" },
    }),
  ]);

  return (
    <AdminShell
      title="Orders, fulfillment, and refunds"
      description="Review order state, fulfill from a selected warehouse, cancel safely, and issue partial or full refunds."
    >
      <section className="space-y-5">
        {orders.map((order) => (
          <article key={order.id} className="shell-card rounded-[1.5rem] p-6">
            <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
              <div>
                <p className="eyebrow">{order.channel.name}</p>
                <h2 className="mt-2 text-2xl font-semibold">{order.number}</h2>
                <p className="mt-2 text-sm text-[var(--muted)]">
                  {order.status} • payment {order.paymentStatus} • {order.email}
                </p>
              </div>
              <p className="text-lg font-semibold">{formatMoney(order.totalAmount, order.currencyCode)}</p>
            </div>

            <div className="mt-5 grid gap-4 lg:grid-cols-[1fr_0.95fr]">
              <div className="space-y-3">
                {order.lines.map((line) => (
                  <div key={line.id} className="rounded-[1.25rem] border border-[var(--border)] bg-white/70 px-4 py-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-medium">{line.productName}</p>
                        <p className="text-sm text-[var(--muted)]">{line.variantName} • {line.sku}</p>
                      </div>
                      <p className="text-sm">{line.quantityFulfilled}/{line.quantity} fulfilled</p>
                    </div>
                    <form action={fulfillOrderAction} className="mt-4 grid gap-3 md:grid-cols-[1fr_1fr_0.8fr_auto]">
                      <input type="hidden" name="orderId" value={order.id} />
                      <input type="hidden" name="orderLineId" value={line.id} />
                      <select name="warehouseId" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3">
                        {warehouses.map((warehouse) => (
                          <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>
                        ))}
                      </select>
                      <input name="quantity" defaultValue="1" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3" />
                      <button type="submit" className="rounded-full border border-[var(--border)] bg-white px-4 py-3 text-sm font-medium">
                        Fulfill Line
                      </button>
                    </form>
                  </div>
                ))}
              </div>

              <div className="grid gap-4">
                <form action={refundOrderAction} className="rounded-[1.25rem] border border-[var(--border)] bg-white/70 p-4">
                  <input type="hidden" name="orderId" value={order.id} />
                  <p className="eyebrow">Refund</p>
                  <div className="mt-3 grid gap-3">
                    <input name="amount" placeholder="Amount in cents" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3" />
                    <input name="reason" placeholder="Customer return" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3" />
                    <button type="submit" className="rounded-full border border-[var(--border)] bg-white px-4 py-3 text-sm font-medium">
                      Issue Refund
                    </button>
                  </div>
                </form>

                <form action={cancelOrderAction} className="rounded-[1.25rem] border border-[var(--border)] bg-white/70 p-4">
                  <input type="hidden" name="orderId" value={order.id} />
                  <p className="eyebrow">Cancel</p>
                  <p className="mt-3 text-sm text-[var(--muted)]">Releases outstanding allocations on unfulfilled lines.</p>
                  <button type="submit" className="mt-4 rounded-full border border-[var(--border)] bg-white px-4 py-3 text-sm font-medium">
                    Cancel Order
                  </button>
                </form>

                <div className="rounded-[1.25rem] border border-[var(--border)] bg-white/70 p-4">
                  <p className="eyebrow">Fulfillments</p>
                  <div className="mt-3 space-y-2">
                    {order.fulfillments.map((fulfillment) => (
                      <p key={fulfillment.id} className="text-sm text-[var(--muted)]">
                        {fulfillment.status} from {fulfillment.warehouse.name}
                      </p>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </article>
        ))}
      </section>
    </AdminShell>
  );
}
