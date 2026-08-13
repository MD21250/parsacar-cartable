# Master Execution Plan — Parsacar Cartable

Date: 2026-08-14

## Purpose

Convert the current v20 Conditional Go state into the intended operational system described by the project requirements.

## Baseline

- Production baseline: v20.0.0
- Production commit: 470bec418a0017395a59e46f5a378768261890f5
- Current main baseline: e98bde7ad170edeaf04613638431156d3bd0ebc0

## Execution Order

### Phase 1 — Governance and Safety

- Enable GitHub branch protection for main.
- Keep production changes through approved workflow only.
- Preserve additive and idempotent migration rules.

### Phase 2 — Production Confidence

- Perform read-only D1 health verification.
- Define backup retention, RPO and RTO.
- Perform documented restore drill.

### Phase 3 — Real Operational Flow

Validate one complete vehicle lifecycle:

Purchase → Intake → Documents → Tasks → Parts → Costs → Bank → Sale → Delivery → Archive

The target model is one operational event with multiple controlled views.

### Phase 4 — Financial Completion

- Real bank reconciliation sample.
- Official Sepidar template acquisition.
- Trial import with duplicate and rollback validation.

### Phase 5 — User Acceptance

Test real roles:

- Management
- Finance
- Operations
- Employees
- Technical users

Validate permissions, mobile usage and workflows.

## Rules

- Do not modify Production data without backup and approval.
- Do not convert uncertain historical data into live financial or inventory records.
- Do not bypass server-side permissions.
- Every change requires evidence and regression validation.
