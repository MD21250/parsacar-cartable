# Operations Pilot Data Protection

This contract applies only to the permanent `pilot-real` environment and its separately named Worker, D1 database and R2 bucket.

## Fixed resources

- The committed `wrangler.pilot-real.jsonc` database ID is immutable across code deployments. A new database is not a deployment mechanism.
- Production and P0 Staging resources are outside this environment and must never be referenced by the pilot config.
- The real pilot may contain the authorized Operations account and reference authorization rows, but no synthetic, demo, UAT or P0 business records.

## Before every migration

1. Record the current deployed Worker version and D1 Time Travel bookmark/timestamp.
2. Export the complete D1 database to a private mode-0600 file outside the repository.
3. Record table row counts, `PRAGMA foreign_key_check`, migration ledger and schema version.
4. Apply only reviewed, additive, versioned and retry-safe migrations through the committed pilot migration directory.
5. Verify the ledger, row counts, foreign keys and representative Operations reads before deploying code.

Destructive `DROP`, `TRUNCATE`, bulk `DELETE`, database recreation and database-ID replacement are prohibited. Breaking changes must use expand, dual-read/write, bounded backfill and later contract phases with a separately approved compatibility and rollback plan.

## Deploy and rollback

- Deploy code against the same D1/R2 bindings and keep the previous Worker version ID.
- Writes require stable identifiers, actor attribution, audit events and an idempotency key. User-visible deletion is soft deletion; evidence bytes and immutable audit lineage remain preserved.
- If the new Worker is unhealthy, roll back only the Worker version. Do not restore D1 as a routine code rollback.
- Restore rehearsal uses a separately named temporary D1 database. Compare schema, ledger, row counts and foreign-key results, then delete the rehearsal resource after evidence is recorded.

## Compatibility gate

Before handoff and after every later deploy, verify that pre-deploy vehicle, ownership-cycle, task, evidence, provider-work and inventory records retain their IDs, relationships, audit history and editability through the current API. A feature without a reliable backend write path remains disabled with the Persian maintenance message.
