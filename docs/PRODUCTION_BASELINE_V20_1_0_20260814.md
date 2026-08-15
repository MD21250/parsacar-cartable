# Production Baseline — Parsacar Cartable v20.1.0

Date: 2026-08-14  
Status: engineering release verified; operational acceptance remains **Conditional Go**

## Canonical release identity

| Item | Verified value |
|---|---|
| Production release | `20.1.0` |
| Deployed source commit | `a3b155094229211bf671dd28717e02d87b358706` |
| Cloudflare Worker Version ID | `9be0395e-8a90-4b69-a3b4-c6d7ddbca96e` |
| Repository main at evidence reconciliation | `39aaef6747f51be67de884c571b7ec79bd40e277` |
| Production migration | `drizzle/0027_vehicle_closure_archive.sql` |
| Final release verification | Actions run `31791200616` |
| Final release receipt | Artifact `9215535218`; digest `sha256:8fbfa69473cbe9c324c6b895cf2292d7df9de608672aaf8b6aada97f8432e362` |
| Machine UAT preflight | Actions run `31793302283` |
| Machine UAT receipt | Artifact `9216357733`; digest `sha256:a9af305c5f8e8527618484ba60dc073b6a0f3041ac71873e419f88413d9fc0dd` |

The deployed source commit is the release identity. Later governance, evidence, UAT and unreleased-fix commits on `main` are not Production application code unless a new Production receipt proves otherwise.

## What the release evidence proves

The original release run `31789105515` completed the fresh D1/referenced-R2 backup, isolated restore, migration 0027, post-migration integrity checks and Worker deployment. It failed only in the following HTTP-header assertion, so it did not produce the final receipt.

The independent read-only finalizer `31791200616` then proved:

- live `x-parsacar-release: 20.1.0`;
- `cache-control` contains `no-store`;
- `x-frame-options: DENY`;
- Production D1 `quick_check=ok`;
- zero foreign-key violations;
- `vehicle_closures` exists;
- no Production mutation by the finalizer.

The read-only machine UAT preflight `31793302283` additionally proved unauthenticated role-home redirects, `/api/session` denial without a session, D1 integrity and non-sensitive readiness of the nine expected active accounts. It deliberately does not replace human/device UAT.

## Release operations after verification

The version-specific release workflow and both version-specific finalizers were one-time controls. After the receipts above were verified, they were retired so migration 0027 and the v20.1.0 deployment cannot be accidentally repeated from a stale helper workflow.

Reusable controls remain:

- `.github/workflows/ci.yml`
- `.github/workflows/dependency-security.yml`
- `.github/workflows/deploy-production.yml`
- `.github/workflows/production-health-readonly.yml`
- `.github/workflows/production-backup-dr.yml`
- `.github/workflows/uat-production-preflight-v20.1.0.yml` while human UAT is open

The recurring backup remains enabled. Its D1 export output is captured and URL-shaped values are redacted before any failure output is printed.

## Git tag and GitHub Release provenance

At the time of this reconciliation, GitHub contains only tag/release `v20.0.0`. The missing `v20.1.0` tag does not mean Production deployment failed, but it is a release-provenance gap.

The required immutable tag target is:

`v20.1.0 -> a3b155094229211bf671dd28717e02d87b358706`

Do not point `v20.1.0` at current `main`, because current `main` includes later non-deployed governance/evidence commits.

## Open operational gates

Full operational Go is not declared while these gates remain open:

- Issue #43 — branch protection or an explicitly accepted fallback;
- Issue #50 — official installed-version Sepidar template and trial import;
- Issue #53 — real-user, role and device UAT;
- Issue #58 — explicit preservation/classification of residual bank-row amounts;
- timed disposable-environment recovery rehearsal for the RTO target;
- real bounded bank reconciliation and vehicle lifecycle acceptance.

## Binding safety boundary

- Do not rerun the retired v20.1.0 migration/deploy sequence.
- Do not deploy current `main` merely to eliminate documentation drift.
- Do not reset, recreate, replace or destructively migrate Production D1.
- Do not print credentials, session data, private backup contents or signed export URLs.
- Do not auto-confirm, merge, reject, delete or otherwise mutate the 2,318 uncertain master-review rows.
- Do not use uncertain master rows as canonical evidence in UAT, finance, inventory or a vehicle closure.
