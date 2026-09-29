# Testing and debugging

Debug setup before debugging business rules. Confirm the test URL is one absolute file path below a unique temporary directory, disconnect Prisma, run `npm run db:push`, run `npm run db:seed`, verify the seeded SKU exists, and copy the resulting database as the baseline. Before each case disconnect again, copy the baseline bytes, and remove `-journal`, `-wal`, and `-shm` siblings. This ordering avoids the relative CLI path failure and the missing-table failure seen in earlier attempts. A terminal Vitest report must show a nonzero test count and zero failures; a JSON record marked running is not proof. The focused run uses the actual public commerce functions and real SQLite persistence, with fake fetch only at the provider seam. For a failing duplicate fulfillment test, capture rows before and after and verify the command did not open a write transaction. For a replay test, assert both the receipt and unchanged transaction, payment, audit, and delivery counts. Reset persistent mocks between independent cases. These checks establish local service behavior and fixture isolation. They do not establish crash consistency, live provider semantics, browser or live HTTP behavior, or cross-process uniqueness for simultaneous first-use keys. State those limits beside the evidence so a future maintainer does not mistake a sequential integration suite for a distributed concurrency proof.

The commerce fixture sets one absolute `DATABASE_URL` before importing the Prisma client. `db:push` and `db:seed` operate on a unique temporary directory; a copied seeded database is restored for each test. This avoids the canonical `dev.db` and prevents relative-path mismatches. Always disconnect Prisma before replacing SQLite bytes and remove journal, WAL, and shared-memory files.

The suite is 11 production-flow tests in one file. Earlier attempts failed with import-order, missing-schema, hook-timeout, and worker-timeout errors; those records are historical diagnostics. A passing run must show a terminal Vitest summary with nonzero tests. Mock-only assertions cannot prove SQLite rollback, provider behavior, or cross-process uniqueness.

## The exclude, and why it is not cosmetic

`npm test` runs `vitest run`. The archived pre-change copies under `astraupskill/original/` include the old test file, and collecting it would reseed the canonical `dev.db`. The config states that in the file itself (`vitest.config.ts`):

```ts
  test: {
    environment: "node",
    // astraupskill/original/ holds byte-identical copies of the PRE-change source,
    // including the old commerce.test.ts. That archived test reseeds the canonical
    // dev.db via `npm run db:push` / `npm run db:seed`, so Vitest must never collect it.
    exclude: ["**/node_modules/**", "**/dist/**", "**/astraupskill/**"],
    fileParallelism: false,
    hookTimeout: 120_000,
    testTimeout: 120_000,
  },
```

## The fixture, in code

Two things make this fixture safe, and both are in the first 20 lines of
`src/lib/commerce/commerce.test.ts`:

~~~ts
const testDatabase = vi.hoisted(() => {
  const tempRoot = (process.env.TEMP ?? process.env.TMP ?? "C:/Windows/Temp").replaceAll("\\", "/");
  const directory = `${tempRoot}/e13-commerce-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const url = `file:${directory}/commerce.db`;
  process.env.DATABASE_URL = url;
  return { directory, originalUrl: process.env.DATABASE_URL, baselineUrl: `file:${directory}/seed.db`, url };
});
~~~

`vi.hoisted` runs this **before** the module imports below it, which is the
only reason `DATABASE_URL` is already set when the Prisma client is
constructed. Move it into a `beforeAll` and the client binds to whatever your
`.env` says - which is `file:./dev.db`, your real development database. The
path is absolute and per-process (`process.pid`), so two runs cannot collide.

The teardown refuses to delete anything outside that directory:

~~~ts
// afterAll
if (!directory.startsWith(tempRoot)) {
  throw new Error("Refusing to remove a database path outside the test temporary directory");
}
~~~

Copy that guard into any fixture you write that deletes files. It costs three
lines and it is the difference between a cleanup step and an accident.

## Why `vitest.config.ts` has an exclude

`astraupskill/original/` contains a byte-identical copy of the **pre-change**
test file, so that you can diff it. Vitest's default `include` matches
`**/*.test.ts` anywhere in the project, so it used to collect that copy too -
and the old copy calls `execSync("npm run db:push")` and `db:seed` using the
project's `DATABASE_URL`, i.e. your real `dev.db`. The config now says:

~~~ts
exclude: ["**/node_modules/**", "**/dist/**", "**/astraupskill/**"],
~~~

This is also why the delivered test count is **11**, not 17. Seventeen was the
sum of the 11 production tests and the 6 tests in that archived copy.

`tsconfig.json` needed the same treatment for the same reason. Its `include`
is `**/*.ts`, so `tsc --noEmit` was compiling the archived copy too and failing
with two errors from an older Vitest API:

~~~
astraupskill/original/src/lib/commerce/commerce.test.ts(125,29): error TS2558: Expected 0 type arguments, but got 1.
~~~

The fix is one line, `"exclude": ["node_modules", "astraupskill/original"]`.
The general rule is worth keeping: **a reference copy of old code inside the
project tree is still code to every tool that globs.** Whenever you ship a
"before" snapshot, check every glob that could pick it up - the test runner,
the compiler, the linter and the bundler each have their own.

## Failure lab: make it red on purpose

Run the suite once so you know it is green (about seven minutes). Then break
one thing at a time, re-run, and write down the *first* failing assertion.

1. **Undo the refund fix.** In `refundOrder`, restore the original guard:

   ~~~ts
   const refundedAmount = order.refunds.reduce((sum, refund) => sum + refund.amount, 0);
   if (refundedAmount + amount > payment.amountCaptured) { ... }
   ~~~

   Expect `"uses the remaining captured balance for sequential refunds"` to
   fail on the *second* refund, not the first. Ask yourself why the first one
   still passes - that is exactly why this bug survived in production code.

2. **Undo the uniqueness check.** Delete `|| seenLineIds.has(line.orderLineId)`
   from the Phase 1 loop. Expect the duplicate-line test to fail on the
   before/after snapshot comparison (`expect(after).toEqual(before)`), because
   the same reservation was consumed twice.

3. **Move a check across the boundary.** Move the order-state guard above
   `prisma.$transaction`, using a `prisma.order.findUnique` of its own. The
   tests still pass - and that is the lesson: the suite cannot see the TOCTOU
   window you just opened. Write down what test *would* catch it (two
   processes, one cancelling between the check and the write) and note that
   this suite does not run it.

Restore each change from `original/src/lib/commerce/orders.ts` before moving
on.
