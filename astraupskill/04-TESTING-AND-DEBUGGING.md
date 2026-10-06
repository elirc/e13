# Testing and debugging

This repo gives you two feedback loops. Use the fast one to think and the slow
one to prove.

## Loop 1: dependency-free harnesses (under a second)

The pre-transaction guards in `orders.ts` are pure: they read only their
arguments and throw `AppError`. You can therefore load the **real source** of
those lines and run them with Node's built-in test runner - no `npm ci`, no
Prisma client, no database.

Save this file **outside the repo** (for example next to it, as
`../e13-harness/command-guards.test.mjs`) and run it from the e13 root:

```bash
node --test ../e13-harness/command-guards.test.mjs
```

```js
// command-guards.test.mjs - needs Node 22.13+ (node:module stripTypeScriptTypes)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

class AppError extends Error {
  constructor(message, code = "APP_ERROR", status = 400) { super(message); this.code = code; this.status = status; }
}

// Cut the real source of an exported async command from its first line up to
// (not including) `return prisma.$transaction(`, i.e. only the pre-transaction guards.
function loadGuards(name) {
  const src = readFileSync("src/lib/commerce/orders.ts", "utf8");
  const start = src.indexOf(`export async function ${name}(`);
  const end = src.indexOf("return prisma.$transaction(", start);
  assert.ok(start >= 0 && end > start, `could not find ${name} in orders.ts`);
  const fn = src.slice(start, end).replace("export ", "") + `  return "PASSED_PRE_TRANSACTION_GUARDS";\n}`;
  return new Function("AppError", `${stripTypeScriptTypes(fn)}\nreturn ${name};`)(AppError);
}

const createFulfillment = loadGuards("createFulfillment");
const refundOrder = loadGuards("refundOrder");

test("valid fulfillment input reaches the transaction", async () => {
  assert.equal(await createFulfillment("o", "w", [{ orderLineId: "a", quantity: 1 }, { orderLineId: "b", quantity: 2 }]), "PASSED_PRE_TRANSACTION_GUARDS");
});

for (const [label, lines] of [
  ["empty list", []],
  ["duplicate line id", [{ orderLineId: "a", quantity: 1 }, { orderLineId: "a", quantity: 1 }]],
  ["blank line id", [{ orderLineId: "  ", quantity: 1 }]],
  ["zero quantity", [{ orderLineId: "a", quantity: 0 }]],
  ["fractional quantity", [{ orderLineId: "a", quantity: 1.5 }]],
  ["NaN quantity", [{ orderLineId: "a", quantity: Number.NaN }]],
  ["unsafe quantity", [{ orderLineId: "a", quantity: Number.MAX_SAFE_INTEGER + 1 }]],
]) {
  test(`fulfillment rejects ${label} before any database work`, async () => {
    await assert.rejects(createFulfillment("o", "w", lines), { code: "INVALID_INPUT", status: 400 });
  });
}

test("refund guards: amount and key are checked before the transaction", async () => {
  assert.equal(await refundOrder("o", 40, null, "k1"), "PASSED_PRE_TRANSACTION_GUARDS");
  for (const amount of [0, -5, 1.5, Number.NaN]) {
    await assert.rejects(refundOrder("o", amount, null, "k1"), { code: "INVALID_REFUND", status: 400 });
  }
  await assert.rejects(refundOrder("o", 40, null, "   "), { message: "Refund idempotency key is required." });
});
```

Expected: `# tests 9`, `# pass 9`, `# fail 0`. Node prints an
`ExperimentalWarning` for type stripping; that is noise.

**Why this is honest evidence.** The harness does not copy the algorithm - it
slices it out of `src/lib/commerce/orders.ts` at run time. Delete
`|| seenLineIds.has(line.orderLineId)` from a scratch copy and run the harness
against that copy, and exactly one test goes red:
`not ok 3 - fulfillment rejects duplicate line id before any database work`.
What it **cannot** tell you: anything inside the transaction - permission,
order state, allocation, rows written. That is Loop 2's job.

## Loop 2: the Vitest integration suite (about four minutes)

```bash
npm ci
npx prisma generate                       # the client is generated code
npx vitest run src/lib/commerce/commerce.test.ts
npx vitest run src/lib/commerce/commerce.test.ts -t "sequential refunds"   # one case
```

11 tests, one file. The recorded full run took 229 s. It is slow because each
test disconnects Prisma and copies a seeded SQLite file back into place.

### How the fixture keeps your `dev.db` safe

`src/lib/commerce/commerce.test.ts:7-20`:

```ts
const testDatabase = vi.hoisted(() => {
  const tempRoot = (process.env.TEMP ?? process.env.TMP ?? "C:/Windows/Temp").replaceAll("\\", "/");
  const directory = `${tempRoot}/e13-commerce-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const originalUrl = process.env.DATABASE_URL;
  const url = `file:${directory}/commerce.db`;
  const baselineUrl = `file:${directory}/seed.db`;
  process.env.DATABASE_URL = url;
  return {
    directory,
    originalUrl,
    baselineUrl,
    url,
  };
});
```

`vi.hoisted` runs before the `import ... from "@/lib/commerce"` lines below
it. That matters because `src/lib/env.ts:3` reads `DATABASE_URL` **once, at
import**, falling back to `file:./dev.db`, and `src/lib/prisma.ts` builds the
client from it. Set the variable in a `beforeAll` instead and the client is
already bound to the fallback - your development database.

Then, in order:

1. `beforeAll` (`commerce.test.ts:126-130`): disconnect, run `npm run db:push`
   and `npm run db:seed` with the temp URL (`resetDatabase`, lines 38-45, which
   also refuses to run if the URL is not the temp one), then copy
   `commerce.db` to `seed.db` as the baseline.
2. `beforeEach` (lines 132-135): disconnect, copy `seed.db` back over
   `commerce.db`, delete `-journal`/`-wal`/`-shm` siblings.
3. `afterAll` (lines 137-147): refuse to delete anything that is not a direct
   child of the temp root named `e13-commerce-*`, then remove the directory and
   restore the original `DATABASE_URL`.

```ts
// commerce.test.ts:139-143
const target = path.resolve(testDatabase.directory);
const tempRoot = path.resolve(process.env.TEMP ?? process.env.TMP ?? "C:/Windows/Temp");
if (!target.startsWith(`${tempRoot}${path.sep}`) || !path.basename(target).startsWith("e13-commerce-")) {
  throw new Error("Refusing to remove a database path outside the test temporary directory.");
}
```

Copy that guard into any fixture that deletes files.

### Why `vitest.config.ts` and `tsconfig.json` exclude `astraupskill`

`astraupskill/original/src/lib/commerce/commerce.test.ts` is the pre-change
test file, kept for diffing. Its `resetDatabase` runs `db:push` / `db:seed`
with **no** temp URL, so `db:push` uses your `.env` `DATABASE_URL` if one
exists (`scripts/db-push.ts` loads `dotenv/config`) and otherwise, like
`db:seed` via `src/lib/env.ts`, falls back to `file:./dev.db` - your
development database. Vitest's default include
matches `**/*.test.ts`, so before the exclude a plain `npm test` collected it
and reseeded your development database. The exclude is at
`vitest.config.ts:16`:

```ts
exclude: ["**/node_modules/**", "**/dist/**", "**/astraupskill/**"],
```

That is also why an old record says "17 tests in 2 files": 11 real tests plus
the 6 in the archived copy. `tsconfig.json` (`"exclude": ["node_modules", "astraupskill/original"]`)
exists for the same reason - its `include` is `**/*.ts`, so `tsc --noEmit`
was type-checking the archived copy and failing on its older Vitest typing.

The general rule: **a reference copy of old code inside the project tree is
still code to every tool that globs.**

## Reading a failure

| Symptom | Likely cause |
|---|---|
| `rejects.toMatchObject` fails with "promise resolved" | the guard you expected never fired; the command *succeeded* |
| `{ code: "FORBIDDEN", status: 403 }` where you expected 404/409 | you called the command without an actor; `assertPermission` runs first inside the transaction |
| `toEqual(before)` fails | the command wrote something before throwing outside `tx`, or did not throw at all |
| `PrismaClientInitializationError` / missing table | `npx prisma generate` not run, or `db:push` failed (check `npx` is on `PATH` - `db-push.ts:31` shells out to it) |
| Hook timeout at 120 s | first `beforeAll` is slow on a cold `npx`; it has its own 600 s timeout (`commerce.test.ts:130`) |

## Failure lab: make it red on purpose

Run the suite green once. Then make **one** change at a time in
`src/lib/commerce/orders.ts`, re-run, write down the first failure, and
restore with `git checkout -- src/lib/commerce/orders.ts`.

1. **Restore the old balance rule.** Replace the guard at `orders.ts:570-572` with
   the original two lines (see 03, Hunk 4). Expect
   `"uses the remaining captured balance for sequential refunds"` to fail at
   `commerce.test.ts:324` - the second `refundOrder` call throws
   `INVALID_REFUND`. The first refund still passes; that is why the bug lived.
2. **Remove the uniqueness check.** Delete `|| seenLineIds.has(line.orderLineId)`
   (`orders.ts:268`). The duplicate-line test fails at the `rejects.toMatchObject`
   on line 290, **not** at the snapshot comparison: with the guard gone the
   command resolves. Read the write loop at `orders.ts:340-391` to see the
   damage it did: both iterations consume the *same* reservation from the
   stale in-memory list, `quantityFulfilled` reaches 2, the order is
   `FULFILLED`, yet one unit of reservation survives.
3. **Move the state guard outside the transaction.** Read the order with
   `prisma.order.findUnique` before `prisma.$transaction` and throw there. All
   11 tests still pass. The suite is sequential, so it cannot see the
   time-of-check/time-of-use window you just opened.
4. **Swap replay and balance.** Move the `if (payment.amountCaptured <= 0 || ...)`
   block above the `existingTransaction` lookup. All 11 tests **still pass**:
   the replay test (`commerce.test.ts:330-352`) replays a *partial* refund, so
   the balance is still 60 when the retry arrives. Nothing covers replaying
   the refund that emptied the payment. Exercise 9 in 05 writes that test.

Labs 3 and 4 are the important ones: a green suite only proves what it
exercises.
