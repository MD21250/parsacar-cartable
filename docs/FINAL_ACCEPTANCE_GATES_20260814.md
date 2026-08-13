# Final Acceptance Gates — Parsacar Cartable — 2026-08-14

## Purpose

Separate what is already engineered and evidenced from what still requires an external artifact, a real human/device, a GitHub plan capability, or a consequential Production release action.

This document prevents the remaining work from being confused with missing application features and prevents any unsupported claim of full acceptance.

## Current truth boundary

### Repository `main`

- SHA: `9db8a556324bbdbe0205798714a3870ceaea56f2`
- Contains the post-v20 governance, confidence, backup/DR, persistent Worker/API E2E, optional-money bind correction and canonical vehicle close/archive implementation.
- Migration `0027_vehicle_closure_archive.sql` exists in source and is additive.
- CI and dependency-security checks passed after the canonical closure/archive merge.

### Verified deployed Production

- Version: `20.0.0`
- Commit: `470bec418a0017395a59e46f5a378768261890f5`
- The post-v20 application code and migration 0027 are **not claimed deployed**.
- Production must remain independent from repository `main` until a fresh backup/preflight/migration/deploy/smoke receipt proves a later release.

## Engineering gates already completed

### Governance baseline

- Master execution plan and development safety checklist are in the repository.
- Pull-request safety template is strengthened.
- CODEOWNERS, CI, manual Production environment and main-only deployment branch policy exist.
- GitHub private-repository branch protection remains externally blocked by the current plan capability; issue #43 tracks this.

### Production D1 confidence

Time-stamped read-only Production check passed:

- `quick_check = ok`
- foreign-key violations = 0
- application table count = 96 at the recorded check
- view count = 5
- Production mutation = false

### Backup and recovery evidence

Recurring backup/DR validation is implemented and a live run passed:

- remote Production quick/FK passed;
- D1 export succeeded;
- isolated SQLite restore passed quick/FK;
- every R2 object referenced by the restored D1 was captured;
- private backup-bucket upload/download SHA-256 round trip passed;
- only a non-sensitive receipt was published to GitHub;
- Production mutation = false.

Adopted objectives:

- RPO target: 24 hours
- RTO target: 4 hours

The RTO remains a target until a timed full-service disposable-environment rehearsal is evidenced.

### Persistent five-vehicle Worker/API E2E

A disposable in-memory D1-compatible database replays the real migrations and exercises `worker.fetch` for five synthetic vehicles. Coverage includes:

- vehicle create;
- purchase contract;
- intake/handover;
- yearbook + follow-up task;
- idempotent source submission;
- inventory receipt/consumption;
- supplier invoice;
- manager financial claim that remains unconfirmed;
- sale contract;
- customer handover;
- confirmed synthetic bank-statement transactions;
- purchase/invoice/sale reconciliation;
- role-gated vehicle dossier;
- Alireza financial denial;
- canonical final archive after settlement/obligation/plate-transfer checks;
- retry idempotency and FK integrity.

The test exposed and caused correction of a real D1 binding bug: omitted optional money fields now bind as explicit `null` rather than `undefined`.

### Canonical vehicle close / active archive

Repository `main` now contains a manager-only close/archive gate. It requires:

1. canonical sale deal;
2. customer handover;
3. confirmed bank-statement reconciliation covering the full sale price;
4. zero open legal obligations;
5. explicit resolution of open sale-deal obligations;
6. explicit plate-transfer decision.

Successful closure creates immutable closure evidence and marks the vehicle sold/archived without deleting its history. The legacy direct `sales_operations.status = بسته‌شده` shortcut is blocked.

Again: this capability is implemented and CI-verified on `main`; it is not yet claimed active in Production.

## Gates that cannot truthfully be closed by repository automation alone

### A. Production release of post-v20 work

Status: **prepared but not executed by the current connector**.

A reviewed release branch/PR was prepared with exact version synchronization, a fresh full backup, isolated restore proof, migration 0027 only, post-migration D1 checks, exact Worker deploy, release-header smoke and receipt. The consequential merge/deploy action was blocked by the tool safety boundary, so it was not bypassed.

Acceptance evidence still required:

- approved exact `main` SHA;
- fresh immediate pre-release backup + restore proof;
- migration 0027 checksum and application receipt;
- post-migration quick_check=ok / FK=0;
- deployed Worker receipt;
- `x-parsacar-release` header for the new release;
- smoke of role pages/API.

### B. Official Sepidar import

Status: **external artifact required — issue #50**.

No official installed-version blank XLS/XLSX import sample was found in the supplied conversation files or connected Library. Parsacar must not fabricate an official posting template.

Required:

- official blank payment-notice import sample from the installed Sepidar environment;
- official blank receipt import sample;
- supported internal-transfer method/format;
- current account/detail/counterparty code references;
- disposable/test company or backup environment for trial import;
- import/reconciliation/duplicate/rollback evidence.

Until then, the current Sepidar CSV is control-only.

### C. Real-user and device UAT

Status: **external human/device evidence required — issue #53**.

Required users include management, finance, operations, self-scope employee and technician roles. Required device coverage includes iOS Safari, Android Chrome and desktop browser.

This includes real Push subscription/delivery/unsubscribe and real Voice microphone/transcription/draft/cancel/confirm evidence.

### D. Real finance reconciliation UAT

Status: **real-source evidence required**.

Synthetic and code-level reconciliation is strong, but final accounting sign-off requires at least one controlled real bank-statement batch reconciled against the corresponding invoice/deal/ledger evidence with no duplicate or over-allocation.

Required evidence:

- redacted/source-controlled bank statement batch;
- exact bank/card/account/IBAN identity match;
- duplicate fingerprint check;
- allocation to a real invoice/deal/cost;
- control totals before/after;
- finance-role sign-off.

### E. Timed RTO rehearsal

Status: **environment/evidence required**.

Current backup workflow proves export, restore and data integrity. To convert the four-hour RTO from a target to evidence, run a timed full-service recovery in a disposable non-Production environment and record the elapsed time, role smoke and file resolution.

### F. GitHub branch protection

Status: **platform-plan blocker — issue #43**.

The repository policy forbids direct-main changes and layered controls exist, but GitHub reports the private repository cannot enable the desired protection/ruleset under the current plan. Do not claim enforcement until the account capability changes or the owner formally accepts the documented fallback.

### G. Historical branch cleanup

Status: **deliberately not destructive — issue #45**.

Historical branches are preserved until unique commits are classified. No branch should be deleted merely because its name looks old.

## Definition of full operational acceptance

The project may move from Conditional Go to full operational Go only when all of the following are evidenced:

- the intended post-v20 release is actually deployed with a time-stamped Production receipt;
- no open P0/P1 product defect remains;
- real-user/device UAT is signed;
- real bank/finance reconciliation UAT is signed;
- official Sepidar trial import passes if direct Sepidar import is part of the accepted scope;
- the RTO/RPO policy has sufficient recovery evidence for the owner's risk tolerance;
- governance limitations are either technically enforced or explicitly accepted by the owner.

## Non-negotiable data rules during remaining acceptance

- Never auto-resolve uncertain master-review rows.
- Never guess money, bank ownership, vehicle identity or settlement.
- Never treat a contract/note as proof that money moved.
- Never count one economic event twice because it appears in bank, contract, invoice, message and ledger.
- Never reset/delete/replace Production D1 to simplify testing.
- Never deploy from a feature branch.
- Never print or commit secrets, credentials, raw financial data or private backup contents.
