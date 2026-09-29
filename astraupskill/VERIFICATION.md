# Verification

## What was actually run

The delivered suite is **11 tests in one file**, `src/lib/commerce/commerce.test.ts`.

An earlier record (`e13_tests_verified_20260913`) reads "2 test files and 17/17
tests passed". That number is not the production suite: the second file was
`astraupskill/original/src/lib/commerce/commerce.test.ts`, the byte-identical
**pre-change** copy shipped for diffing, which Vitest's default `include` was
collecting. `vitest.config.ts` now sets
`exclude: ["**/node_modules/**", "**/dist/**", "**/astraupskill/**"]`, so the
archived copy can no longer run, and `tsconfig.json` now sets
`"exclude": ["node_modules", "astraupskill/original"]`, because `tsc --noEmit`
was compiling the same archived copy and failing on it (TS2558, twice). Read the headline as 11, and treat 17 as a
historical artifact of that collection bug. Lint, TypeScript `--noEmit` and
Next production build records are `e13_lint_final3`, `e13_typecheck_final2`
and `e13_build_final1`.

That archived copy mattered for more than arithmetic: it calls
`execSync("npm run db:push")` and `db:seed` against the project's own
`DATABASE_URL` (`.env`: `file:./dev.db`). Before the exclude, a plain
`npm test` would push schema to and reseed your development database - the
exact hazard `05-PRACTICE.md` warns about.

## Requirements

- **Node 22.x** and **npm 10.x** (the recorded runs used Node 22.16.0).
- `npm ci` (not `npm install`) so the lockfile decides versions.
- `npx prisma generate` after install, before the first test run - the Prisma
  client is generated code and the suite imports it.
- No `DATABASE_URL` override in your shell. The fixture sets its own absolute
  temporary path; an inherited value can defeat it.

## Repeat it

```powershell
# Windows PowerShell, from the e13 project root
npm ci
npx prisma generate
npm test -- --run src/lib/commerce/commerce.test.ts --reporter=dot
npm run typecheck
npm run lint
```

```bash
# macOS / Linux
npm ci
npx prisma generate
npm test -- --run src/lib/commerce/commerce.test.ts --reporter=dot
npm run typecheck
npm run lint
```

**The suite takes minutes, not seconds.** The delivery recorded 421 s; a re-run
on 2026-09-17 (Node 22.16.0, plain `npm test`) took 229 s and reported
`Test Files 1 passed (1) / Tests 11 passed (11)`. It is not hung: every test
disconnects Prisma and copies a seeded SQLite baseline back into place, and
that file copy dominates the runtime. If you want a faster
edit loop while writing a new test, use `-t "part of the test name"` to run one
case.

## What the evidence proves, and what it does not

It proves real fulfillment, refund, checkout and webhook flows against real
SQLite persistence, with a fake `fetch` only at the payment-provider seam, and
that rejected commands leave rows unchanged.

It does not prove: a live payment provider, browser or HTTP-server behavior,
crash consistency, behavior against a generated production database, or
cross-process uniqueness when two processes use the same idempotency key for
the first time simultaneously. GraphQL `listOrders` still has global permission
behavior with no separately repaired channel filter, and checkout oversell
concurrency is out of scope.

## Known shape difference

On a valid replay, `refundOrder` returns
`tx.order.findUniqueOrThrow({ include: { refunds: true, payments: true } })`,
while the normal path returns a result assembled further down the function. No
test asserts that the two shapes match. If you consume this API, read both
return statements before assuming one shape.
