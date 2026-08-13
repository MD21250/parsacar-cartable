# Master Execution Plan — Parsacar Cartable

Date: 2026-08-14

## Purpose

Convert the current v20 Conditional Go state into the intended operational system described by the project requirements, without bypassing Production safety, data-review rules, or server-side permissions.

## Verified Baseline

- Production version: `20.0.0`
- Production commit: `470bec418a0017395a59e46f5a378768261890f5`
- Current `main`: `e98bde7ad170edeaf04613638431156d3bd0ebc0`
- `main` is 2 commits ahead of Production and 0 behind.
- Current `main` CI run `31687714007`: success.
- Repository is private.
- Production deployment is manual and restricted to `main` through the `production` environment.
- No Production data, D1 schema, R2 objects, user records, or uncertain review rows were modified during this planning/audit phase.

## Target Operating Model

The target remains the original Parsacar model:

**Purchase → Intake → Documents → Tasks/Work → Parts/Inventory → Costs/Invoices → Bank → Sale → Delivery → Archive**

The governing domain principle is **one real event, one canonical record, multiple controlled views**. Forms are process entry points; they must not create parallel ledgers or duplicate financial/inventory effects.

## Phase 1 — Governance and Safety

### Status: audited; protection capability blocked by current GitHub plan

Verified safeguards already present:

- `AGENTS.md` requires one short-lived branch per task and forbids direct Production deployment from development branches.
- `CODEOWNERS` assigns repository ownership to `@MD21250`.
- Pull request template requires test, RBAC, database-safety, secret/data, changelog, and separate Production approval checks.
- `CI` runs on pull requests and pushes to `main`.
- `Deploy Production`:
  - runs only by manual `workflow_dispatch`;
  - requires exact confirmation `DEPLOY_PRODUCTION`;
  - requires a D1 migration declaration;
  - runs tests and Wrangler dry-run before deploy;
  - never runs D1 migrations automatically;
  - uses GitHub Environment `production`.
- Production environment currently allows deployment from branch `main` only.

Governance gap:

- `main` is currently `protected=false`.
- GitHub repository rulesets API returned HTTP 403: private-repository rulesets/branch protection require a GitHub plan upgrade (or making the repository public, which is not acceptable for this private project).
- Tracking issue: `#43 P1 Governance: enforce main protection or approve documented fallback`.

Temporary policy until issue #43 is resolved:

1. Never write directly to `main` for project work.
2. Start every task from the latest `main`.
3. Use a short-lived branch and Pull Request.
4. Require green CI before merge.
5. Treat a direct push to `main` as a governance incident requiring review.
6. Production deploy remains a separate owner-approved action; merge does not imply deploy.

Branch hygiene observation:

- Historical development/release/ops branches remain in the repository.
- No branch was deleted in this phase because several historical branches may contain unique commits/evidence.
- Example: `feature/domain-event-core` is diverged from current `main`; it must not be reused as the base for new work without an explicit compare/recovery decision.

### Phase 1 exit criteria

- [x] Current main SHA recorded.
- [x] Production SHA kept separate from main.
- [x] Current CI verified green.
- [x] Deployment workflow reviewed.
- [x] Production environment branch policy reviewed (`main` only).
- [x] CODEOWNERS and PR template reviewed.
- [x] Branch protection limitation identified and tracked in issue #43.
- [x] Development safety checklist created.
- [ ] Owner decision on GitHub plan / branch-protection fallback recorded in issue #43.

Phase 1 is therefore **operationally prepared with one explicit governance blocker**, not fully closed.

## Phase 2 — Production Confidence

Do these before any new schema-changing feature work:

1. Perform a **read-only** current D1 health receipt:
   - schema/table count;
   - `PRAGMA quick_check`;
   - foreign-key violation count;
   - no business-row mutation.
2. Define and approve:
   - RPO;
   - RTO;
   - D1/R2 backup retention;
   - restore-drill cadence.
3. Perform a documented restore drill outside Production.

No Production migration is authorized by this execution plan.

## Phase 3 — Real Operational Flow

Create a non-Production test/staging path and validate a complete controlled vehicle lifecycle through real UI/API routes:

Purchase → Intake → Documents → Tasks → Work Orders → Parts → Supplier Invoice/Cost → Bank Reconciliation → Sale → Delivery → Archive

Acceptance requires:

- canonical vehicle identity throughout;
- no duplicate domain event from retries or second-module entry;
- role-based financial filtering;
- no negative stock;
- no bank over-allocation;
- audit trail for material changes;
- one-event/multiple-view consistency;
- no leakage into live Production business data.

## Phase 4 — Financial Completion

1. Reconcile one redacted real bank sample to Parsacar ledger/invoice/deal records.
2. Obtain the official Sepidar import template for the installed version.
3. Run trial import in a safe Sepidar test company/environment.
4. Validate duplicate detection, rollback/reversal strategy, batch totals and reconciliation.
5. Do not label Sepidar as complete until the official import succeeds.

## Phase 5 — User Acceptance

Run role UAT for:

- Pejman / Mobin — management;
- Zahra — finance;
- Alireza — operations without sensitive finance;
- Amir / Dariush / Abolfazl / Yousef — self-scoped work;
- Moslem — assigned technical work only.

Validate direct URLs/API denial paths, mobile layout, upload, weak network/retry, Push and Voice on actual target devices.

## Non-Negotiable Rules

- Never reset, delete, recreate or replace Production D1.
- Never run destructive Production migrations.
- Never promote uncertain historical rows into live finance/stock automatically.
- Never infer an unknown amount, owner, vehicle identity or bank allocation.
- Bank statement is evidence of actual money movement; internal transfer is not income/expense.
- AI/Voice remains proposal-first and confirmation-required.
- Permission enforcement is server-side; hiding UI is not authorization.
- Every material change requires evidence and regression validation.

## Next Execution Action

Proceed to **Phase 2A: read-only Production D1 health verification** only when a read-only Cloudflare/D1 query path is available. Until then, no Production mutation is justified. In parallel, issue #43 remains the owner decision required to close the governance protection gap.
