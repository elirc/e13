# Verification

## What was run, and when

**2026-09-17 (recorded, not re-run since).** Full Vitest suite, Node 22.16.0,
plain `npm test`: `Test Files 1 passed (1) / Tests 11 passed (11)` in 229 s.
The original delivery recorded 421 s for the same suite. Lint, `tsc --noEmit`
and `next build` results are recorded under the external run ids
`e13_lint_final3`, `e13_typecheck_final2` and `e13_build_final1`; those logs
are not stored in this repository.

**2026-10-06 (documentation refresh).** `node_modules` was not installed and
the Vitest suite was **not** re-run. What was run, from the repo root with
Node 22.16.0:

- `command-guards.test.mjs` from 04 plus the Exercise 2 test from 06:
  `# tests 10`, `# pass 10`, `# fail 0`.
- The same harness against a scratch copy of `orders.ts` with
  `|| seenLineIds.has(line.orderLineId)` removed: exactly
  `not ok 3 - fulfillment rejects duplicate line id before any database work`.
- The RBAC harness (Exercise 4 / 06): `# pass 5`.
- The money harness (Exercise 3 / 06): `# pass 3`.

The integration exercises (6-9) and the trace tables in 07 were checked by
reading the code they depend on, line by line, not by execution. Treat them as
reviewed, not as run.

## The test count is 11, not 17

An earlier record (`e13_tests_verified_20260913`) reads "2 test files and
17/17 tests passed". The second file was
`astraupskill/original/src/lib/commerce/commerce.test.ts` (6 tests), the
pre-change copy kept for diffing, which Vitest's default include collected.
`vitest.config.ts:16` now excludes `**/astraupskill/**`, and
`tsconfig.json` excludes `astraupskill/original` because `tsc --noEmit` was
type-checking the same copy and failing on it (TS2558, twice).

That copy mattered beyond arithmetic: its `resetDatabase` runs `db:push` and
`db:seed` without a temporary URL, so before the exclude a plain `npm test`
would rebuild and reseed your development database (`.env`'s `DATABASE_URL`,
or the `file:./dev.db` fallback in `src/lib/env.ts:3`).

## Repeat it

```bash
# from the e13 project root (PowerShell or bash - the commands are the same)
npm ci
npx prisma generate
npx vitest run src/lib/commerce/commerce.test.ts
npx tsc --noEmit
npm run lint
```

`package.json` has no `typecheck` script; call `tsc` through `npx`. Do not set
`DATABASE_URL` in your shell before the suite - the fixture sets its own
absolute temporary path, and it refuses to reset any other URL
(`commerce.test.ts:39-41`).

**The suite takes minutes.** Each test disconnects Prisma and copies a seeded
SQLite file back into place. For an edit loop use `-t "part of a test name"`
or, for pre-transaction logic, the harnesses in 04.

## What the evidence proves, and what it does not

It proves: the fulfillment, refund, checkout and webhook commands behave as
asserted against real SQLite persistence, with a fake `fetch` only at the
webhook-delivery seam; rejected commands leave the snapshotted rows unchanged;
and (harnesses) the current pre-transaction guards reject the listed inputs.

It does not prove: a live payment provider; browser or HTTP-server behavior
(including the admin forms, which are broken - see 06, review item 1); crash
consistency; cross-process uniqueness when two processes use one idempotency
key for the first time; channel-scoped order listing (`listOrders` has none);
or checkout oversell under concurrency.

## Correction to an earlier note (2026-10-06)

A previous version of this page said that a replayed `refundOrder` returns a
different shape from a normal refund. That is not true of the current code:
the replay return (`orders.ts:561-567`), the `!recorded.created` return
(`orders.ts:587-593`) and the normal return (`orders.ts:651-657`) are the same
`tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { refunds: true, payments: true } })`.
