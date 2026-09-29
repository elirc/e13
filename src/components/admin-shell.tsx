import Link from "next/link";

export function AdminShell({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 px-6 py-8 md:px-10">
      <header className="shell-card flex flex-col gap-4 rounded-[1.75rem] px-6 py-6 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="eyebrow">Admin Dashboard</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">{title}</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--muted)]">{description}</p>
        </div>
        <nav className="flex flex-wrap gap-2 text-sm">
          {[
            ["/admin", "Overview"],
            ["/admin/products", "Products"],
            ["/admin/channels", "Channels"],
            ["/admin/inventory", "Inventory"],
            ["/admin/orders", "Orders"],
            ["/admin/promotions", "Promotions"],
            ["/admin/apps", "Apps"],
          ].map(([href, label]) => (
            <Link
              key={href}
              href={href}
              className="rounded-full border border-[var(--border)] bg-white/70 px-4 py-2 transition hover:bg-white"
            >
              {label}
            </Link>
          ))}
        </nav>
      </header>

      {children}
    </div>
  );
}
