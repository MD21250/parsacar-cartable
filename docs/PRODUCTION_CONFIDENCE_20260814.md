# Production Confidence Gate — 2026-08-14

## Purpose

Establish a time-stamped, non-mutating Production D1 integrity receipt before any new application, migration, or financial integration work.

## Baseline

- Current application release: `20.0.0`
- Verified deployed Production commit before this phase: `470bec418a0017395a59e46f5a378768261890f5`
- Repository `main` after Phase 1: `11c80a4e71baf82dc8fbf24111ab00d1bb7a80f8`
- Production and repository main remain intentionally independent until a separate deployment is approved.

## Read-only gate

The workflow `.github/workflows/production-health-readonly.yml` may execute only these Production D1 reads:

1. `PRAGMA quick_check;`
2. `PRAGMA foreign_key_check;`
3. count application tables from `sqlite_schema`;
4. count views from `sqlite_schema`.

The workflow must not execute `INSERT`, `UPDATE`, `DELETE`, `DROP`, `ALTER`, `CREATE`, migration, import, seed, reset, or any application API write.

A successful receipt requires:

- `quick_check = ok`;
- zero foreign-key violations;
- a positive table count;
- a non-negative view count;
- `mutationPerformed = false` in the receipt.

The receipt is non-sensitive and may be retained as a GitHub Actions artifact for 30 days. Raw query copies are removed from the runner.

## Schedule

The check runs on the first merge of its workflow, can be run manually, and is scheduled once per week. It shares the `parsacar-production` concurrency group with Production deployment so the read-only check does not overlap a deployment.

## Stop conditions

Stop Phase 2 immediately if:

- `quick_check` is not `ok`;
- any foreign-key violation is returned;
- Cloudflare authentication/binding resolution fails;
- the table/view count cannot be parsed;
- any command would require a write to Production.

## Governance incident recorded during setup

While preparing this phase, an empty placeholder workflow file was accidentally created directly on `main` in commit `c4745ad58ac5c99cf4f6d70f2633764a8b9f73c3`. It contained no executable workflow and made no Production, D1, R2, user-data, or application change. The mistake is being corrected through this normal branch/PR and is recorded rather than hidden. It reinforces why branch protection remains a P1 governance item.

## Next gate after health receipt

After a successful read-only health receipt:

1. establish the backup/DR policy and automated private backup workflow;
2. prove export, local restore, checksum, quick/FK, and referenced-R2 round-trip;
3. record RPO/RTO targets and the remaining limitation of not performing a destructive Production restore drill.
