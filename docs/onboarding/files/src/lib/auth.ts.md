# `src/lib/auth.ts`

## What This File Is For

This file handles authentication mechanics for both staff users and apps. It is a security/infrastructure helper with some identity-mapping logic.

## Why This File Matters

It teaches several important ideas:
- separating authentication from authorization
- turning raw credentials or tokens into a typed `Actor`
- supporting both browser-session and API-token callers in the same app

## Key Exports / Main Units

- `hashPassword`, `verifyPassword`: password hashing helpers
- `hashAppToken`, `generateAppToken`: integration token helpers
- `createSessionToken`: signs a user session JWT
- `setSessionCookie`, `clearSessionCookie`: browser session cookie management
- `loginWithPassword`: email/password login flow
- `getSessionActor`: resolves the currently signed-in browser user
- `authenticateRequest`: resolves a request caller from app token, bearer token, or cookie

## How It Works

The file has three main responsibilities.

### 1. Credential processing

Observed from code:
- Passwords use bcrypt.
- App tokens are hashed with SHA-256 before storage/lookup.

### 2. Session creation and verification

Observed from code:
- User sessions are JWTs signed with a symmetric secret from `env`.
- The payload includes user id, email, role, and channel access.

### 3. Actor resolution

Observed from code:
- `authenticateRequest` tries app token first, then bearer token, then cookie-based session.
- It always resolves to a typed `Actor` shape or `null`.

Why that matters:
- Callers higher in the stack do not need to know where identity came from.

## How It Connects To Other Files

Inbound:
- Login server actions call `loginWithPassword`.
- GraphQL route handling calls `authenticateRequest`.
- Admin layout uses `getSessionActor`.

Outbound:
- Depends on `src/lib/prisma.ts` to load users and apps.
- Depends on `src/lib/rbac.ts` for actor types.
- Depends on `src/lib/env.ts` and `src/lib/json.ts`.

## Important Design Choices

- One auth helper supports both user sessions and app integrations.
- Actor conversion functions normalize stored JSON text into useful runtime shapes.
- The database is re-checked after token verification, which helps handle deactivated users/apps.

Tradeoffs:
- JWTs keep request auth simple, but revocation is only as strong as the subsequent database checks.
- App tokens are safer at rest because only hashes are stored, but token scope validation still depends on application logic.

## Things A Junior Dev Should Notice

- Authentication answers "who is this?" It does not answer "what are they allowed to do?"
- `channelAccess` is parsed from text, so malformed stored data could cause surprising behavior.
- The cookie path and max age define real product behavior, not just technical detail.

## Code Review Lens

Focus on:
- whether credentials are normalized consistently, especially email and token comparison
- whether new auth flows still resolve to the same `Actor` contract
- whether failure paths return safely without leaking information
- whether any new code trusts a verified token more than the database-backed identity

Subtle bugs:
- adding a new auth path that skips the active-user check
- comparing unhashed and hashed app tokens incorrectly
- returning partially trusted user data directly from token payload without reloading the database

## Common Change Scenarios

- Add a new login method.
  Also inspect how it should produce a session token and whether `Actor` shape still fits.

- Add app token rotation.
  Also inspect app creation flows and any place tokens are surfaced or compared.

- Add more session claims.
  Also inspect `rbac.ts` and any code that depends on the actor shape.

## Suggested Exercises

- Trace one successful admin login from form input to cookie storage.
- Trace one GraphQL request authenticated as an app token rather than a user.
- Identify one reason the code reloads the user from Prisma after verifying the JWT.

## Observed Facts vs Inference

Observed from code:
- The file supports user passwords, JWT sessions, cookies, bearer auth, and app-token auth.
- It converts database rows into `UserActor` and `AppActor`.

Inference / likely intent:
- The team wants one place where identity is normalized so downstream layers can stay simpler and more consistent.
