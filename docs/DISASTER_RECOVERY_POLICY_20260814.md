# Disaster Recovery Policy — Parsacar Cartable

Date: 2026-08-14
Status: operational target adopted under delegated owner authority

## Scope

This policy covers the Parsacar Cartable Production D1 database and every R2 object currently referenced by Production records in:

- `attachments.object_key`
- `voice_notes.object_key`
- `master_import_batches.source_object_key`

The application Worker can be redeployed from the verified GitHub source; D1 and referenced R2 objects require protected backups.

## Recovery objectives

### RPO — 24 hours

Target maximum data-loss window: **24 hours**.

Control: a full backup is scheduled daily at 19:30 UTC (23:00 Tehran at the current UTC+03:30 offset). GitHub scheduled workflows can start late, so the actual receipt timestamp is the authoritative backup time.

A backup is valid only when its receipt proves:

- Production D1 remote `quick_check = ok` before export;
- Production D1 remote foreign-key violations = 0;
- D1 export is non-empty and contains schema;
- isolated local restore succeeds;
- restored `quick_check = ok`;
- restored foreign-key violations = 0;
- every R2 object referenced by the restored D1 is captured;
- the private backup bundle is uploaded and downloaded again with an identical SHA-256.

### RTO — 4 hours

Target maximum service recovery time after an approved disaster declaration: **4 hours**.

This is an operational target, not an unconditional guarantee. It becomes proven only after a timed recovery rehearsal that includes application redeploy plus restored non-Production data verification. Production is never overwritten merely to prove the target.

## Backup location

Backups are stored under the dedicated private R2 bucket:

`parsacar-cartable-backups`

Object prefix:

`system-backups/full/`

The normal application bucket `parsacar-cartable-files` remains separate.

No SQL export, full backup archive, R2 object content, credential, or signed URL may be uploaded as a GitHub Actions artifact or committed to the repository. GitHub receives only a non-sensitive receipt.

## Retention

- Minimum required retention: **35 days** of successful daily backups.
- No automatic deletion is enabled in the initial policy because an incorrect cleanup rule is a greater risk than modest storage growth at current project size.
- Cleanup/lifecycle automation may be introduced only after a dry-run inventory identifies exactly what would be removed and preserves at least the minimum retention window plus any designated milestone backup.
- The known v20 release backup and immediate pre-v20 backup remain milestone evidence and must not be removed by routine retention.

## Recovery procedure

### 1. Declare the restore point

Choose a specific successful receipt by timestamp and checksum. Never use “latest” without recording its exact object key and SHA-256.

### 2. Restore outside Production first

1. Download the private backup bundle from `parsacar-cartable-backups`.
2. Verify its recorded SHA-256 before extraction.
3. Restore `d1-production.sql` into an isolated local or disposable non-Production SQLite/D1 target.
4. Run `PRAGMA quick_check;` and require `ok`.
5. Run `PRAGMA foreign_key_check;` and require zero rows.
6. Compare expected schema/object counts.
7. Verify each referenced R2 object in `r2-manifest.jsonl` by SHA-256.

### 3. Application validation

Using the restored non-Production data:

- start/deploy the exact approved Worker version;
- smoke authentication and role boundaries;
- open representative vehicle, task, yearbook, inventory and finance views;
- verify no financial field leaks to non-finance roles;
- verify files can be resolved from the restored R2 set;
- record the elapsed recovery time.

### 4. Production recovery is a separate incident action

Restoring over Production is never part of a routine drill. It requires an actual incident, an identified restore point, a fresh preservation copy of the damaged/current state when possible, and an auditable decision record.

Never:

- reset D1 to “start fresh”;
- seed demo data into Production;
- overwrite Production before validating the restore elsewhere;
- restore a D1 backup without its referenced R2 objects when those objects are required;
- use a backup whose checksum or restore checks fail.

## Monitoring and evidence

Workflow: `.github/workflows/production-backup-dr.yml`

A successful run creates:

- one encrypted/private-at-rest R2 backup bundle under the backup bucket;
- one JSON receipt beside the bundle in private R2;
- one non-sensitive GitHub Actions receipt artifact retained for 30 days;
- no persistent runner copy.

Any failed scheduled backup is a P1 operational issue because it threatens the 24-hour RPO target.

## Current limitation

The daily workflow proves export, isolated D1 restore, D1 integrity, referenced-R2 capture and private-bucket round-trip. A timed full service restoration to a disposable Cloudflare environment remains a separate non-destructive rehearsal. Until that rehearsal is completed, the **RTO 4-hour target is adopted but not fully evidenced**.
