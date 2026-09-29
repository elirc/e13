# Job-readiness pack: commerce orders, fulfillment and refunds (e13)

The `astraupskill/` course next door teaches how this service works. This folder turns the same repository into material for interviews for CRUD and back-end web roles: what a panel will ask, what you say, and what you practise.

## The one-paragraph pitch

I repaired three correctness defects in a Next.js 16 + Prisma 7 commerce service that owns checkout, orders, fulfillment and refunds over SQLite. Fulfillment accepted an array of lines with no validation at all, so two entries naming the same order line each passed the per-line remaining-quantity check and together consumed stock twice. The refund balance rule double-counted: it added historical refunds to the requested amount and compared that against `payment.amountCaptured`, which the same code path already decrements on every refund, so a legitimate second refund was rejected. And idempotency keys were looked up but not bound to anything, so one key could be replayed against a different payment, kind or amount. Each fix is one boundary decision, and each is covered by a test in an 11-test suite that runs against a fresh temporary SQLite database.

## Target stack

This is on-stack for TypeScript/Node and Next.js roles: Prisma transactions, interactive `$transaction` callbacks, Zod-adjacent input validation, money as integer minor units, HTTP-shaped error codes. The transaction and idempotency answers translate directly to ASP.NET Core with EF Core (`SaveChanges` inside an explicit transaction, a unique index plus `DbUpdateException` handling in place of the `findUnique`-then-`create` pattern), and it is worth saying so when the interviewer's stack is .NET.

## Two-week route

- Days 1-2: `01-INTERVIEW-QUESTIONS.md` screening group. Open every cited line.
- Days 3-5: the deep-dive group, one defect per sitting. Diff `src/lib/commerce/orders.ts` against `astraupskill/original/src/lib/commerce/orders.ts` while you read.
- Days 6-7: `03-CODE-READING-DRILL.md`, ten minutes each, answers closed.
- Days 8-9: rehearse `02-STORIES-AND-RESUME.md` aloud; time the 60-second summary.
- Days 10-12: do `04-TAKE-HOME.md` against the real suite. Budget for it: a full `npm test` took 229 seconds on the last recorded run.
- Day 13: `05-SYSTEM-DESIGN-FOLLOWUPS.md` on a whiteboard.
- Every day: `06-FLASHCARDS.md`.

## Files

- [01-INTERVIEW-QUESTIONS.md](01-INTERVIEW-QUESTIONS.md)
- [02-STORIES-AND-RESUME.md](02-STORIES-AND-RESUME.md)
- [03-CODE-READING-DRILL.md](03-CODE-READING-DRILL.md)
- [04-TAKE-HOME.md](04-TAKE-HOME.md)
- [05-SYSTEM-DESIGN-FOLLOWUPS.md](05-SYSTEM-DESIGN-FOLLOWUPS.md)
- [06-FLASHCARDS.md](06-FLASHCARDS.md)

One warning carried over from the course: never run the archived suite under `astraupskill/original/`. It calls `npm run db:push` and `db:seed` against the project's own `DATABASE_URL`, which is `file:./dev.db`. `vitest.config.ts` excludes `**/astraupskill/**` for exactly that reason.
