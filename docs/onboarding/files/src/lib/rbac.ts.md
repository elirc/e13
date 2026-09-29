# `src/lib/rbac.ts`

## What This File Is For

This file defines permission vocabulary and checks whether an `Actor` is allowed to perform an action. It is an authorization helper.

## Why This File Matters

This file is important because it turns broad roles into concrete reviewable permissions. It also teaches a useful lesson:

- authorization is easier to reason about when the rest of the code asks for specific capabilities rather than hard-coding role names everywhere

## Key Exports / Main Units

- `Permission`: union of permission strings used across the app
- `UserActor`, `AppActor`, `Actor`: normalized caller types
- `hasPermission(actor, permission, channelId?)`
- `assertPermission(actor, permission, channelId?)`

## How It Works

The file maps each `RoleType` to a list of permissions in `rolePermissions`.

`hasPermission` then checks:
1. whether there is an actor at all
2. whether the actor has the requested permission
3. whether channel scoping should further restrict the action

Important nuance:
- instance admins bypass channel scoping
- apps use explicit `scopes` rather than role mapping
- empty `channelAccess` is treated as effectively unrestricted for non-admin callers

## How It Connects To Other Files

Inbound:
- GraphQL resolvers call `assertPermission`.
- Order service methods call `assertPermission`.
- Admin layout calls `hasPermission` to gate dashboard access.

Outbound:
- Depends on `AppError` from `src/lib/errors.ts`.
- Uses `RoleType` from the Prisma schema.

## Important Design Choices

- Permission names are action-oriented, which makes call sites readable.
- App actors and user actors share one authorization interface.
- Channel scope is checked separately from role capability.

Tradeoff:
- This is simpler than a fully dynamic policy engine, but it puts pressure on developers to remember to call it consistently at boundaries.

## Things A Junior Dev Should Notice

- Roles are not checked directly in most business code; permissions are.
- Channel scoping is a second dimension of authorization, not a replacement for permission checks.
- The meaning of empty `channelAccess` deserves careful thought whenever you change permission behavior.

## Code Review Lens

Focus on:
- whether a new action deserves a new permission instead of piggybacking on an old one
- whether a sensitive write path is calling `assertPermission` in every reachable entry point
- whether channel-specific actions pass `channelId`

Subtle bugs:
- enforcing permissions in GraphQL but not in server actions
- adding a role without updating `rolePermissions`
- forgetting to scope an action to the relevant channel

## Common Change Scenarios

- Add a new admin workflow.
  Check whether an existing permission truly fits or whether a new permission is clearer.

- Add channel-specific app behavior.
  Inspect both app scope parsing in auth and channel checks here.

## Suggested Exercises

- Pick three mutations in `src/graphql/schema.ts` and explain why each uses the permission it does.
- Find one place where `channelId` matters and one place where it does not.
- Propose a new permission name for "manage webhooks only" and describe where you would thread it through.

## Observed Facts vs Inference

Observed from code:
- Authorization is permission-based with optional channel scoping.
- App actors and user actors are both supported.

Inference / likely intent:
- The team wanted a lightweight, understandable RBAC model rather than a complex policy system.
