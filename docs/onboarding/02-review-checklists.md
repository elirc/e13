# Review Checklists

These checklists are tailored to this repository, but they should still be useful in similar modern full-stack applications with service layers, GraphQL APIs, server actions, and relational persistence.

## Business Logic / Services

What to look for:
- Does the logic live in the right service file, or is it leaking into UI or resolver code?
- Are state transitions explicit and complete?
- Are invariants enforced near the write path, not just at the caller?
- Does the code recompute critical values instead of trusting stale input?

Common failure modes:
- Updating one quantity field but not the related ones.
- Changing order status without updating stock or audit state.
- Applying a discount in one path but forgetting another path that also changes totals.
- Assuming a record exists in one channel because it exists globally.

Good questions to ask:
- What must remain true before and after this function runs?
- If this function is retried, what happens?
- What other service owns related business rules?
- Should this be transactional?

Subtle bugs a junior dev might miss:
- Releasing a reservation but forgetting to decrement `reserved`.
- Refunding payment amounts without updating order payment status.
- Creating a product listing in a channel without a matching variant listing.

## API Routes / Controllers / Resolvers

What to look for:
- Is authentication handled consistently?
- Are permission checks present and in the right place?
- Is the boundary code thin, or is business logic creeping into it?
- Are transport-level concerns handled here rather than buried deeper?

Common failure modes:
- Resolver calls a service without checking permissions.
- Request-level safeguards such as rate limiting only exist on some mutations.
- API contract exposes fields that do not match real domain behavior.

Good questions to ask:
- What would happen if an unauthenticated or differently scoped caller hits this path?
- Is validation happening before the service is called?
- Does this mutation return data that reflects the final committed state?

Subtle bugs a junior dev might miss:
- Passing raw strings into enum lookups without considering invalid values.
- Returning stale objects after a service mutates related records.
- Exposing a helpful read query that bypasses channel scoping expectations.

## Database Schema and Persistence Logic

What to look for:
- Are important relationships modeled explicitly?
- Do uniqueness constraints protect invariants the code depends on?
- Does the schema support the business rule being added, or is code compensating for a missing model?
- Are JSON-text fields being used intentionally rather than as a shortcut?

Common failure modes:
- Encoding important relational behavior inside a text blob.
- Missing uniqueness constraints for idempotency or join tables.
- Storing mutable operational data on orders instead of snapshotting it.

Good questions to ask:
- What queries will this schema encourage or make awkward?
- Does this change preserve channel-aware behavior?
- If the app crashes mid-flow, which persisted state is the source of truth?

Subtle bugs a junior dev might miss:
- Allowing two rows that should be unique per channel and entity.
- Adding a nullable field that business logic starts silently depending on.
- Forgetting that snapshot fields protect historical accuracy.

## Frontend State and UI Behavior

What to look for:
- Is the page only composing reads and actions, or is it carrying hidden business logic?
- Do forms submit enough information, but not too much authority?
- Does the UI make assumptions that the server should own?

Common failure modes:
- Client-side assumptions about totals, availability, or permission state.
- Revalidation missing after a mutation.
- UI paths that expose a workflow the backend does not fully validate.

Good questions to ask:
- If JavaScript is slow or the page is stale, does the server still protect correctness?
- Does the action path re-fetch or invalidate the right surfaces?
- Would this page still behave correctly if another user modified the same data?

Subtle bugs a junior dev might miss:
- Using a form field to imply authorization.
- Showing channel or warehouse options that are not actually valid for the current entity.
- Forgetting that server actions run with server privileges and need the same security thinking as API handlers.

## Async Code / Concurrency / Race Conditions

What to look for:
- Are related writes grouped in a transaction?
- Does the code handle retries safely?
- Are concurrent updates to stock, payments, or order state possible?

Common failure modes:
- Double capture or double refund when retries happen.
- Oversell because availability is checked without a consistent write path.
- Partial updates during checkout completion.

Good questions to ask:
- If two requests run at once, what shared records do they touch?
- What prevents duplicate side effects?
- Is there a unique constraint or idempotency key backing this assumption?

Subtle bugs a junior dev might miss:
- Using an in-memory rate limiter as if it were a cross-instance lock.
- Reading stock counts, then updating later without realizing another request may have changed them.
- Basing webhook retry timing on stale attempt counts.

## Auth / Permissions / Security-Sensitive Paths

What to look for:
- Is the caller identified correctly as a user or app?
- Are permission checks present for both admin UI and GraphQL paths?
- Is channel scoping enforced when it matters?
- Is the server recalculating sensitive values?

Common failure modes:
- Resolver has permission checks, but server actions do not pass an actor through.
- App scopes are parsed from text but not validated thoroughly.
- Sensitive flows trust client-submitted numbers or status.

Good questions to ask:
- Who is allowed to call this?
- Is there both a role check and, when needed, a channel check?
- Could a caller use a valid token in the wrong channel?

Subtle bugs a junior dev might miss:
- A helper function being reused in a context where no caller check happens.
- Forgetting to hash or normalize an integration token before comparison.
- Letting a dashboard page be protected while its corresponding action path is less strict.

## Event-Driven / Webhook Code

What to look for:
- Are outbound events persisted before delivery attempts?
- Are retries bounded and observable?
- Is signature generation and verification consistent?

Common failure modes:
- Sending webhooks inline during a critical transaction and coupling correctness to the external network.
- Retrying forever without distinguishing success from failure.
- Delivering an event to an app outside its channel scope.

Good questions to ask:
- What happens if the remote endpoint is down?
- Can the same event be delivered twice, and is that acceptable?
- Is there enough stored data to debug a failed delivery?

Subtle bugs a junior dev might miss:
- Calculating a signature from a different serialized payload than the one actually sent.
- Incrementing attempts but using the wrong next-retry delay basis.
- Forgetting that "failed then retried successfully" is still an important audit story.

## Error Handling and Observability

What to look for:
- Are domain errors turned into meaningful application errors?
- Is the failure mode explicit, or will the caller get a vague exception?
- Are important transitions audited or observable somehow?

Common failure modes:
- Throwing generic errors from service code where callers need actionable failure reasons.
- Swallowing error context in server actions and only redirecting.
- Missing audit entries for security- or money-sensitive changes.

Good questions to ask:
- If this fails in production, what would we know?
- Does the caller get a useful code and message?
- Should this change also create an audit log or webhook event?

Subtle bugs a junior dev might miss:
- Handling an error path but leaving partially mutated state behind.
- Returning success from a resolver even though downstream work silently failed.
- Losing request context that would help correlate behavior later.

## Types, Contracts, and Validation

What to look for:
- Are input types narrow and explicit?
- Are enum-like string inputs validated before use?
- Are JSON-text fields parsed and written consistently?

Common failure modes:
- Trusting string input that is meant to map to an enum.
- Treating parsed JSON blobs as if they were strongly validated contracts.
- Using implicit conventions instead of explicit types for key domain shapes.

Good questions to ask:
- What inputs can be malformed here?
- Is this type encoding a real invariant or just convenience?
- Are we converting between transport and domain types in one place?

Subtle bugs a junior dev might miss:
- Assuming `parseJson` means the contents are valid, when it only means parsing succeeded.
- Forgetting to normalize voucher codes or email addresses before persistence.
- Exposing a field as required in GraphQL when underlying data can still be absent.

## Tests and Missing Coverage

What to look for:
- Does the change touch one of the core invariants already covered by tests?
- If behavior changes, is there a regression test showing the intended rule?
- Are idempotency and race-like paths covered, not just happy paths?

Common failure modes:
- Adding a new branch in a service without a test that exercises it.
- Testing only the GraphQL layer and not the service directly.
- Relying on seed data without noticing which assumptions the test setup depends on.

Good questions to ask:
- What would break silently if this change were wrong?
- Which existing test file is the natural home for a new case?
- Do we need one test for the success path and one for refusal or rollback?

Subtle bugs a junior dev might miss:
- A test that passes because seed data is too forgiving.
- A refund test that never checks the final payment status.
- A fulfillment test that verifies order status but not stock movement.
