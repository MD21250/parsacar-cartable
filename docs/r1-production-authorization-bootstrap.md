# Production authorization bootstrap gate

This route exists only for the cutover case where the required authorization
schema is already present but `d1_migrations` is empty. It does not authorize a
Production write by itself.

## Non-negotiable boundary

- Do not run `wrangler d1 migrations apply` against the current Production D1.
- Do not insert, fabricate, or backfill historical `d1_migrations` rows.
- The direct bootstrap writes only conflict-safe role, capability, and grant
  reference data from `drizzle/0041_r1_authorization_bootstrap.sql`.
- The direct bootstrap creates no membership, assignment, scope, session, or
  user activation.
- A complete verified D1 backup and separate owner authorization are required
  before any future Production apply.

## Read-only preflight

```bash
node tools/r1-production-authorization-preflight.mjs \
  --config wrangler.release.jsonc \
  --database DB
```

The preflight fails closed unless all required tables and columns exist, the
known prerequisite capability IDs are present, reference-data overlaps are
compatible, the foreign-key check is clean, and the ledger exists with exactly
zero rows. Its output contains IDs and counts only; it does not query passwords,
session tokens, or credentials.

## Direct bootstrap preview and future apply

Preview is the default:

```bash
node tools/r1-production-authorization-bootstrap.mjs \
  --config wrangler.release.jsonc \
  --database DB
```

After a separately authorized backup gate, the future apply requires both
`--apply` and the exact confirmation phrase printed by preview. The tool reads
0041, rejects any statement other than `INSERT OR IGNORE` against the three
authorization reference tables, executes the accepted statements inside one
explicit transaction, and verifies the exact resulting roles, capabilities,
grants, zero foreign-key violations, and an unchanged empty ledger.

## Ledger remains blocked

The empty historical migration ledger is deliberately not reconciled by this
route. Even after a successful data-only authorization bootstrap, future
standard migrations remain blocked. Establishing a trusted baseline for the
historical ledger is a separate reconciliation decision with its own backup,
schema comparison, approval, and rollback gate.

Membership activation is also separate. `tools/r1-membership-activation.mjs`
must first show every active subject, access level, proposed role and proposed
scope; apply refuses while any active subject is unmapped.
