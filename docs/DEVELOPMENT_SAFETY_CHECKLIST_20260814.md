# Parsacar Development Safety Checklist

Use this checklist before the first real code change in every task after v20.

## A. Establish the exact baseline

- [ ] Fetch latest `main`.
- [ ] Record the exact `main` SHA in the task/PR.
- [ ] Record the currently deployed Production SHA separately.
- [ ] Confirm whether `main` differs from Production before making any release claim.
- [ ] Do not use a historical feature/release branch as the base unless it is explicitly compared with current `main`.

## B. Work only on a task branch

- [ ] Create one short-lived `feature/`, `fix/`, `docs/`, or `agent/` branch from latest `main`.
- [ ] Do not make project changes directly on `main`.
- [ ] Keep scope focused; do not modify unrelated files.
- [ ] Do not deploy from the task branch.

## C. Protect Production data

Before any database-related work:

- [ ] Classify the change as `no-schema-change` or `schema-change`.
- [ ] If schema changes: migration must be additive, idempotent, retry-safe and non-destructive.
- [ ] Never reset/delete/recreate/replace Production D1.
- [ ] Never remove Production rows as part of migration cleanup.
- [ ] Never seed demo/test data into live tables.
- [ ] Never alter uncertain master-review rows automatically.
- [ ] A Production migration requires a verified complete backup, restore proof, preflight and explicit owner approval.

## D. Preserve business invariants

- [ ] Vehicle identity uses stable explicit identifiers; no merge by model/name alone.
- [ ] Conflicting vehicle IDs/plates go to review, not auto-selection.
- [ ] One real event has one canonical domain effect; do not create parallel ledger effects.
- [ ] Bank-confirmed money movement requires bank-statement provenance.
- [ ] Internal transfer is not income/expense.
- [ ] Unknown amount/owner/vehicle/allocation is never guessed or replaced with zero.
- [ ] Historical/uncertain data does not change live finance or inventory automatically.
- [ ] AI/Voice writes nothing final before explicit confirmation and permission recheck.

## E. RBAC and privacy

For any page/API/query change:

- [ ] Test an allowed role.
- [ ] Test a forbidden role by direct URL/API, not only UI.
- [ ] Verify sensitive financial fields are absent from non-finance payloads.
- [ ] Verify entity-level filters (own/assigned vehicle/task/work order) remain enforced server-side.
- [ ] Verify attachments/downloads use entity/role authorization.
- [ ] No password, hash, salt, token, cookie, key, signed URL, Production log, backup or real business dataset enters Git.

## F. Validation before PR

- [ ] `npm ci` when needed from a clean dependency state.
- [ ] `npm test` passes.
- [ ] Syntax/static/integrity checks pass as applicable.
- [ ] Migration test/replay passes if schema changed.
- [ ] Retry/idempotency is tested for write endpoints when relevant.
- [ ] `CHANGELOG.md` updated for material user/security/DB/role/deployment changes.
- [ ] PR explains user impact, database impact, deployment impact and validation.

## G. Merge is not deploy

- [ ] Green PR/CI does not imply Production deployment approval.
- [ ] Production deploy must come from approved `main` through the manual `production` workflow.
- [ ] Workflow confirmation must be `DEPLOY_PRODUCTION`.
- [ ] D1 migration state must be declared accurately.
- [ ] Worker deploy must be preceded by test + Wrangler dry-run.
- [ ] If schema changed, migration is a separate owner-approved operation after backup/preflight.

## H. Post-change evidence

- [ ] Record resulting commit SHA.
- [ ] Record CI run/result.
- [ ] If deployed, record Production SHA/version and smoke result.
- [ ] If DB changed, record backup, migration receipt, quick/FK result and restore evidence.
- [ ] Update the Master Execution Plan / evidence register when the project status materially changes.

## Current governance caveat — 2026-08-14

`main` is currently unprotected because GitHub rulesets/branch protection for this private repository is blocked by the current GitHub plan. Track the decision in issue #43. Until resolved, branch + PR + green CI + main-only manual Production deployment are mandatory procedural controls.
