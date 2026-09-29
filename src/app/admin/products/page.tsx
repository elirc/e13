import { saveProductAction } from "@/app/admin/actions";
import { AdminShell } from "@/components/admin-shell";
import { formatMoney } from "@/lib/format";
import { prisma } from "@/lib/prisma";

export default async function ProductsPage() {
  const [products, productTypes, categories, taxClasses, channels] = await Promise.all([
    prisma.product.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        variants: {
          include: {
            channelListings: true,
          },
        },
        channelListings: {
          include: {
            channel: true,
          },
        },
      },
    }),
    prisma.productType.findMany({ orderBy: { name: "asc" } }),
    prisma.category.findMany({ orderBy: { name: "asc" } }),
    prisma.taxClass.findMany({ orderBy: { name: "asc" } }),
    prisma.channel.findMany({ orderBy: { name: "asc" } }),
  ]);

  return (
    <AdminShell
      title="Catalog and publication"
      description="Create products, set a primary variant, and publish channel-specific pricing from one editor."
    >
      <section className="grid gap-6 lg:grid-cols-[0.85fr_1.15fr]">
        <form action={saveProductAction} className="shell-card rounded-[1.5rem] p-6">
          <p className="eyebrow">New Product</p>
          <div className="mt-4 grid gap-4">
            <input name="name" placeholder="Product name" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3" />
            <input name="slug" placeholder="product-slug" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3 font-mono text-sm" />
            <textarea name="description" placeholder="Description" className="min-h-28 rounded-2xl border border-[var(--border)] bg-white px-4 py-3" />
            <select name="productTypeId" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3">
              {productTypes.map((item) => (
                <option key={item.id} value={item.id}>{item.name}</option>
              ))}
            </select>
            <select name="categoryId" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3">
              <option value="">No category</option>
              {categories.map((item) => (
                <option key={item.id} value={item.id}>{item.name}</option>
              ))}
            </select>
            <select name="taxClassId" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3">
              <option value="">No tax class</option>
              {taxClasses.map((item) => (
                <option key={item.id} value={item.id}>{item.name}</option>
              ))}
            </select>
            <input name="variantName" placeholder="Default variant name" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3" />
            <input name="sku" placeholder="SKU-001" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3 font-mono text-sm" />
            <select name="channelId" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3">
              <option value="">Create without publication</option>
              {channels.map((item) => (
                <option key={item.id} value={item.id}>{item.name}</option>
              ))}
            </select>
            <div className="grid gap-4 sm:grid-cols-2">
              <input name="priceAmount" placeholder="Price in cents" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3" />
              <input name="compareAtAmount" placeholder="Compare-at in cents" className="rounded-2xl border border-[var(--border)] bg-white px-4 py-3" />
            </div>
            <button type="submit" className="rounded-full bg-[var(--accent)] px-5 py-3 text-sm font-medium text-white transition hover:bg-[var(--accent-strong)]">
              Save Product
            </button>
          </div>
        </form>

        <article className="shell-card rounded-[1.5rem] p-6">
          <p className="eyebrow">Catalog</p>
          <div className="mt-4 space-y-4">
            {products.map((product) => (
              <div key={product.id} className="rounded-[1.25rem] border border-[var(--border)] bg-white/70 p-4">
                <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                  <div>
                    <p className="text-lg font-semibold">{product.name}</p>
                    <p className="font-mono text-xs uppercase text-[var(--muted)]">{product.slug}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {product.channelListings.map((listing) => (
                      <span key={listing.id} className="rounded-full bg-[rgba(29,123,99,0.12)] px-3 py-1 text-xs font-medium">
                        {listing.channel.name}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="mt-4 grid gap-3">
                  {product.variants.map((variant) => (
                    <div key={variant.id} className="flex flex-col gap-2 rounded-2xl border border-[var(--border)] bg-white px-4 py-3 md:flex-row md:items-center md:justify-between">
                      <div>
                        <p className="font-medium">{variant.name}</p>
                        <p className="font-mono text-xs uppercase text-[var(--muted)]">{variant.sku}</p>
                      </div>
                      <div className="flex flex-wrap gap-2 text-sm">
                        {variant.channelListings.map((listing) => (
                          <span key={listing.id} className="rounded-full border border-[var(--border)] px-3 py-1">
                            {listing.currencyCode} {formatMoney(listing.priceAmount, listing.currencyCode)}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </article>
      </section>
    </AdminShell>
  );
}
