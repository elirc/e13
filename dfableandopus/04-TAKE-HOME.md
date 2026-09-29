# Take-home: partial refund cancellation

Budget: 3 to 4 hours. Work in this repository.

## Context you are given

This service exposes commerce commands over GraphQL at `/api/graphql`. Order commands live in `src/lib/commerce/orders.ts` and are re-exported through `src/lib/commerce/index.ts`. Money is integer minor units. `payment.amountCaptured` is the remaining refundable balance: `refundOrder` decrements it on every successful refund (`src/lib/commerce/orders.ts:606-615`). Every money movement against a payment is a `PaymentTransaction` row keyed by a unique `idempotencyKey` (`prisma/schema.prisma:643`).

## The assignment

Support **voiding a refund that has not settled**, as a new command `voidRefund`.

Our operations team occasionally issues a refund against the wrong order. Today there is no way back: `refundOrder` writes a `Refund` with status `SUCCEEDED` (`src/lib/commerce/orders.ts:596-604`) and decrements the payment balance, and nothing reverses it. Add a command that reverses a specific refund and restores the balance, with the same rigour the existing commands have.

### Required signature

```ts
export async function voidRefund(refundId: string, reason: string | null, idempotencyKey: string, actor?: Actor | null)
```

Export it from `src/lib/commerce/orders.ts`; `src/lib/commerce/index.ts` re-exports the whole module, so no change is needed there.

### Acceptance criteria

1. **Input validation before the transaction.** `refundId` must be a non-blank string and `idempotencyKey` must be a non-blank string, each rejected with `AppError(..., "INVALID_INPUT", 400)` and `AppError(..., "INVALID_REFUND", 400)` respectively, following the shape already used at `src/lib/commerce/orders.ts:529-534`. No transaction may be opened for these.
2. **Authorization.** Inside the transaction, after loading the refund and its order, call `assertPermission(actor, "manage_orders", order.channelId)`. A null actor must produce `FORBIDDEN` with status 403.
3. **Not found.** A `refundId` with no row is `NOT_FOUND` with status 404.
4. **State rule.** Only a refund whose status is `RefundStatus.SUCCEEDED` may be voided. Anything else is `AppError(..., "INVALID_REFUND", 409)`. Then set the voided refund's status. `enum RefundStatus` at `prisma/schema.prisma:82-86` has only `PENDING`, `SUCCEEDED` and `FAILED`, so you must either add a member or justify reusing `FAILED`; whichever you choose, say in `NOTES.md` what it means for rows that already exist.
5. **Balance restoration.** `payment.amountCaptured` must be incremented by the refund's amount. Recompute `payment.status` the way `refundOrder` does: `REFUNDED` when the resulting balance is 0, `PARTIALLY_REFUNDED` when some refund exists, and `CAPTURED` when no successful refund remains against the payment. State your rule in the notes; the existing code only handles two of these three cases (`src/lib/commerce/orders.ts:606-607`), so you are extending it.
6. **Ledger entry.** Write a `PaymentTransaction` through `createPaymentTransaction` (`src/lib/commerce/webhooks.ts:56`) with the supplied `idempotencyKey` and `PaymentTransactionKind.VOID`, which already exists at `prisma/schema.prisma:58-64`. Do not insert the row directly; go through the helper so the identity binding applies.
7. **Idempotency.** Calling `voidRefund` twice with the same key, refund and amount must return the stored result and write nothing the second time. Calling it with the same key but a different refund or amount must throw `IDEMPOTENCY_CONFLICT` with status 409. Put the replay check **before** the state rule, for the reason in `src/lib/commerce/orders.ts:556-568`: a replay must be answered from the stored transaction, not re-evaluated against state the first call already changed.
8. **No partial writes on rejection.** A rejected call must leave the payment, the refund and the payment transactions unchanged.
9. **GraphQL surface.** Add the mutation to `src/graphql/schema.ts` next to `refundOrder` (declared at `src/graphql/schema.ts:409`, resolved at `src/graphql/schema.ts:593-594`) with the same thin resolver style: forward args plus `context.actor`, no logic in the resolver.

### Tests you must write

Add them to the existing file `src/lib/commerce/commerce.test.ts`, inside the `describe("commerce flows", ...)` block that starts at line 149. Use the existing helpers `createReadyCheckout`, `completeCheckout` and `getAdminActor`; the fixture already gives each test a fresh database restored from a seeded baseline.

At minimum:

- A round trip: capture 100, refund 40, void that refund, assert `amountCaptured` is back to 100 and the payment status is correct.
- A replay: call `voidRefund` twice with the same key and assert the payment, refunds and transactions are deep-equal before and after the second call. Model it on `src/lib/commerce/commerce.test.ts:338-349`.
- A conflict: reuse the key against a different refund and assert `{ code: "IDEMPOTENCY_CONFLICT", status: 409 }`.
- A rejection with no side effects: void an already-voided refund and assert the snapshot is unchanged, in the style of `src/lib/commerce/commerce.test.ts:282-296`.

### Commands

```bash
npx prisma generate
npm test -- --run src/lib/commerce/commerce.test.ts
npx tsc --noEmit
npm run lint
```

Two warnings. The suite is slow: the last full recorded run took 229 seconds, because every case copies a seeded SQLite baseline file back into place. Use `npm test -- --run src/lib/commerce/commerce.test.ts -t "void"` while you work. And do not set `DATABASE_URL` in your shell; the fixture sets its own absolute temporary path at `src/lib/commerce/commerce.test.ts:7-20` and an inherited value can defeat it.

Note that `package.json` has no `typecheck` script, so run `npx tsc --noEmit` directly.

## What to submit

- A branch with your commits.
- `NOTES.md` at the repository root: the payment status rule you chose and why, whether you added an enum member and what that means for an existing database, and anything you decided not to do.
- The output of the four commands above, pasted.

## Grading rubric

| Criterion | Strong | Weak |
|---|---|---|
| Validation placement | Shape checks sit before `prisma.$transaction`; every check that reads a row is inside the callback on the `tx` client | Everything inside one transaction, or a row read on the base `prisma` client feeding a decision made inside the transaction |
| Idempotency | Replay check precedes the state rule; identity bound to refund and amount, not the key alone; replay returns the stored result with zero writes | Key looked up but not bound; or replay evaluated after the state rule, so a second void returns 409 `INVALID_REFUND` instead of the receipt |
| Balance arithmetic | States the invariant (captured is the remaining refundable balance) and increments it once; handles the three payment-status cases explicitly | Recomputes the balance by summing refund rows, reintroducing the double-count the codebase already fixed; or leaves `status` at `PARTIALLY_REFUNDED` when no refunds remain |
| Tests | Snapshot-based no-side-effect assertions across payment, refund and transaction tables; a replay test and a conflict test; new tests live in the existing file and use the existing fixture | Only `rejects.toThrow()`; or a new test file with its own database setup, which reintroduces the hazard the Vitest `exclude` exists to prevent |
| Error contract | Reuses `AppError` with the codes and statuses already in the file; the resolver adds no logic | New ad-hoc error shapes, or status inferred at the GraphQL layer |
| Schema change | If an enum member is added, the migration cost is named in `NOTES.md` and existing rows are accounted for | Schema edited with no note, or `db:push` run against the developer database |
| Honesty in notes | Names what is not covered, for example that the insert-then-read in `createPaymentTransaction` is still single-process safe only | Claims concurrency safety the code does not have |

## Reviewer's notes

What the reviewer opens first, in order:

1. **The test diff**, before the implementation. If there is no test that asserts the absence of writes on a rejected call, the submission has missed what this codebase is about. The bar is set by `src/lib/commerce/commerce.test.ts:277-297`, which JSON-clones the order graph before and after and asserts deep equality.
2. **Where the transaction opens.** A single `prisma.$transaction` call, with the shape guards above it and every row-reading decision inside it. A read on the base client feeding an inside-the-transaction decision is a time-of-check-to-time-of-use window and is an automatic request-for-changes even if all tests pass, because no test in this suite can catch it.
3. **The order of the replay check and the state rule.** This is the single most diagnostic line in the submission. Getting it right shows the candidate read `refundOrder` rather than pattern-matched it.
4. **Whether the balance was recomputed or incremented.** Summing the refund rows to derive the balance is the exact bug this codebase already fixed once.
5. **`NOTES.md` for what was skipped.** A submission that says "I did not handle two processes voiding the same refund simultaneously; `createPaymentTransaction` does `findUnique` then `create`, and the unique index would surface a raw `P2002`" scores higher than one that says nothing.
6. Migration safety last: whether an enum change was proposed or quietly pushed at a developer database.
