import { adjustStockAction } from "@/app/admin/actions";
import { AdminShell } from "@/components/admin-shell";
import { prisma } from "@/lib/prisma";

export default async function InventoryPage() {
  const [stocks, variants, warehouses] = await Promise.all([
    prisma.stock.findMany({
      orderBy: { quantity: "desc" },
      include: {
        variant: {
          include: {
            product: true,
          },
        },
        warehouse: true,
      },
    }),
    prisma.productVariant.findMany({
      orderBy: { sku: "asc" },
      include: {
        product: true,
      },
    }),
    prisma.warehouse.findMany({
      orderBy: { name: "asc" },
    }),
  ]);

  return (
    <AdminShell
      title="Inventory control"
      description="Track stock by warehouse, inspect allocations and reservations, and apply manual adjustments with an audit trail."
    >
      <section className="grid gap-6 lg:grid-cols-[0.75fr_1.25fr]">
        <form action={adjustStockAction} className="shell-card rounded-[1.5rem] p-6">
          <p className="eyebrow">Adjust Stock</p>
          <div className="mt-4 grid gap-4">
            <select name="variantId" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3">
              {variants.map((variant) => (
                <option key={variant.id} value={variant.id}>
                  {variant.product.name} / {variant.sku}
                </option>
              ))}
            </select>
            <select name="warehouseId" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3">
              {warehouses.map((warehouse) => (
                <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>
              ))}
            </select>
            <input name="quantityDelta" placeholder="10 or -3" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3" />
            <input name="note" placeholder="Cycle count correction" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3" />
            <button type="submit" className="rounded-full bg-[var(--accent)] px-5 py-3 text-sm font-medium text-white transition hover:bg-[var(--accent-strong)]">
              Apply Adjustment
            </button>
          </div>
        </form>

        <article className="shell-card rounded-[1.5rem] p-6">
          <p className="eyebrow">Warehouse Stock</p>
          <div className="mt-4 space-y-3">
            {stocks.map((stock) => (
              <div key={stock.id} className="grid gap-3 rounded-[1.25rem] border border-[var(--border)] bg-white/70 px-4 py-4 md:grid-cols-[1.4fr_0.6fr_0.6fr_0.6fr]">
                <div>
                  <p className="font-medium">{stock.variant.product.name}</p>
                  <p className="font-mono text-xs uppercase text-[var(--muted)]">{stock.variant.sku}</p>
                </div>
                <div>
                  <p className="text-sm text-[var(--muted)]">Warehouse</p>
                  <p>{stock.warehouse.name}</p>
                </div>
                <div>
                  <p className="text-sm text-[var(--muted)]">On hand</p>
                  <p>{stock.quantity}</p>
                </div>
                <div>
                  <p className="text-sm text-[var(--muted)]">Allocated / Reserved</p>
                  <p>{stock.allocated} / {stock.reserved}</p>
                </div>
              </div>
            ))}
          </div>
        </article>
      </section>
    </AdminShell>
  );
}
