# Authorization Foundation — Issue #93 / PR #95

## First reviewable milestone

This slice establishes a person-independent authorization seam without changing
the active Worker routes. It includes:

- Role, Position and Capability persistence contracts;
- temporal Role/Position assignments using `[valid_from, valid_to)` semantics;
- finite, scoped and auditable delegation records;
- a deny-by-default Authorization Service with a stable forbidden error;
- a compatibility adapter based on legacy access classes rather than user IDs;
- a D1 directory adapter that maps migration `0033` rows into service DTOs;
- allowed and forbidden regression tests, including manager-private and finance
  isolation.

Business-manager access does not imply `manager_private.*`. Manager-private
authority is granted only through explicit capability configuration. Developer
and Ops diagnostics are independent and read-only by default; they grant no
manager-private/finance visibility and no economic mutation authority.

The compatibility adapter requires an explicit cutover `validFrom`; it never
invents a 1970 assignment. Sensitive `manager_private.*` and `developer.*`
capabilities are non-delegable by default unless an explicit policy opts in.

## Integration boundary

The service consumes an injected directory with `listAssignments`,
`listCapabilities` and `listDelegationsTo`. `D1AuthorizationDirectory` provides
that mapping for schema `0033`. A later integration slice must route existing
Worker/API checks through this service. Until then, legacy authorization remains
the active runtime authority.

`worker/index.ts`, `src/worker-v18.js`, `src/legacy-core.js` and all vehicle files
are deliberately unchanged to avoid parallel-lane conflicts. This milestone is
therefore reviewable and testable, but not deployable as an authorization
cutover.

Migration `0033` is additive and retry-safe. It is authored only; no migration,
seed or Production operation was executed.
