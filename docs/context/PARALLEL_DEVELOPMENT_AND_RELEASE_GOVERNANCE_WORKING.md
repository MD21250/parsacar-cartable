# Parsacar — Parallel Development & Release Governance — Working Decision

> **Status:** CONFIRMED working architecture decision for final consolidation. This document is not permission to deploy Production and remains on the unified-blueprint working branch until the final architecture pass.

## Goal

Parsacar must be designed so multiple AI models, ChatGPT/Codex accounts, or human developers can safely work on different parts of the project at the same time. The purpose is to reduce idle development time and shorten delivery without creating architecture drift, merge damage, D1 conflicts, or unsafe Cloudflare deployments.

Master rule:

> **Development may be parallel; integration and Production mutation must be controlled and serialized.**

This is a project-level engineering requirement, not merely a temporary workflow preference.

## Required working model

- GitHub remains the source of truth.
- Every concurrent task uses its own short-lived branch.
- One task/scope has one implementation owner at a time.
- Each branch produces its own PR and CI evidence.
- No agent/developer writes directly to `main` for normal feature work.
- No agent/developer deploys an in-progress branch directly to Production.
- Completed independent work may merge while another branch is still in progress.
- Before a later PR merges, it must synchronize with the latest `main`, resolve textual and semantic conflicts, and rerun the relevant full tests.

Example:

```text
main
 ├── feature/finance-reconciliation   ← Agent A
 ├── feature/provider-services        ← Agent B
 ├── feature/media-evidence           ← Agent C
 └── feature/search-reporting         ← Agent D
```

If Agent A finishes first, A can pass CI/review and merge to `main` while B/C/D continue on their branches. The unfinished branches do not enter Production. When B is ready, B first incorporates the latest `main`, validates compatibility, and only then merges.

## Production is single-lane

Production must have one controlled release path:

```text
parallel branches/PRs
        ↓
controlled merges to main
        ↓
release gate
        ↓
ONE Production queue
        ↓
Cloudflare Worker / D1 / R2
```

Rules:

- Production deploys must never run concurrently.
- Production D1 migrations must never run concurrently.
- Backup/restore validation, migrations, deployment, and other consequential Production operations must share an exclusive Production concurrency/lock strategy.
- Cloudflare Dashboard or local `wrangler deploy` must not become an alternative uncontrolled Production path for individual agents.
- Production should be reproducible from an approved/tested GitHub `main` commit/release candidate.
- A branch still under development must have zero effect on the live site simply because another branch is being deployed.

## Database and migration governance

Parallel code development is allowed; database evolution is more constrained.

- Migration identity/ordering must be coordinated centrally; two agents must not independently create conflicting migration numbers/semantics.
- Agents may author migrations on feature branches, but Production application is performed only by the release pipeline after integration.
- Migrations should remain additive, retry-safe/idempotent where practical, and compatible with controlled rollout/rollback boundaries.
- A migration that changes a shared canonical contract must be treated as a dependency for other branches, not as an isolated local implementation detail.
- No agent directly resets, recreates, or destructively rewrites Production D1.
- Existing project rule remains: fresh verified backup/restore evidence is required before consequential Production schema/data operations when applicable.

## Avoid semantic conflicts, not only Git conflicts

Git can detect overlapping text edits but cannot reliably detect contradictory domain designs.

Example dangerous parallelism:

- Agent A assumes expense ownership is `vehicle_id`-based.
- Agent B simultaneously changes canonical costing to `ownership_cycle_id`.
- The files may merge without a textual conflict while the architecture becomes inconsistent.

Therefore shared canonical contracts must have architectural ownership and cannot be changed independently by parallel agents.

High-risk shared contracts include at least:

- Vehicle Asset / VIN / temporal plate / Ownership Cycle
- Party/person/provider identity
- Canonical Event envelope
- Money/currency semantics
- Financial obligations, bank facts, allocations and reconciliation
- Inventory provenance
- Authorization / Position / Role / Capability
- Attachment/media API
- Audit/idempotency/error contracts
- Time/calendar/Persian normalization

Any branch that needs to change one of these shared contracts must explicitly declare the dependency and integration impact before parallel downstream work proceeds.

## Modular-monolith direction

Do **not** introduce premature microservices merely to enable parallel development.

Prefer a clean modular monolith with explicit module/application-service boundaries so teams/agents can work with reduced file overlap, for example conceptually:

```text
/core
  vehicle/
  parties/
  events/
  finance/
  inventory/
  providers/
  communications/
  media/
  auth/

/application
  vehicle-services/
  finance-services/
  provider-services/
  reconciliation/

/adapters
  web/
  banks/
  sepidar/
  r2/
  future-mcp/
```

Exact repository structure is to be decided during Architecture V2 consolidation; the principle is clear domain boundaries with shared contracts, not a single monolithic file and not premature distributed services.

## Dependency-aware parallelism

Not every task should run in parallel.

Safe/valuable examples after foundations are stable may include:

- deterministic bank parsers
- Media Service
- design system / responsive UI
- Persian search normalization
- report presentation/read models that depend only on stabilized contracts

Unsafe examples before a shared foundation is finalized:

- four agents independently redesigning Party for Finance, Provider, Customer and Partnership
- concurrent incompatible changes to canonical event semantics
- simultaneous independent vehicle identity/cycle redesigns
- multiple uncoordinated D1 migration chains

The project should maintain a lightweight integration/dependency coordinator function. This may initially be performed by architecture/product control plus GitHub/CI rather than by a separate human role.

## PR/preview/testing model

Target workflow:

- independent branch per task
- CI on every PR
- test data must not mutate Production
- preview/test environments may be used for isolated review
- any write-capable preview must not silently point at Production D1
- use local/disposable D1 or a dedicated non-Production integration database for destructive/write testing when needed
- after a prerequisite PR merges, dependent branches sync with latest `main` and rerun tests

A future per-PR preview system is desirable, but it is a development accelerator rather than a reason to weaken Production isolation.

## Release integration policy

Merging and deploying are separate decisions.

A completed PR can merge while other branches remain unfinished. A release may deploy the tested `main` state that excludes those unfinished branches. Later completed branches join a later release.

Before a Production release:

1. identify the exact `main` SHA / release candidate;
2. ensure no unfinished branch is accidentally included;
3. run complete relevant regression/integration tests;
4. run Cloudflare dry-run/preflight as applicable;
5. apply the project backup/migration safety gate if schema/data changes are included;
6. serialize the Production deployment;
7. smoke-test and retain a release receipt.

## Future Cloudflare direction

Use Cloudflare versions/previews/deployments in a controlled manner where useful, but preserve the rule that GitHub source and approved release state are authoritative. Worker code rollback must never be confused with database rollback; D1/R2 state and schema compatibility require their own safety strategy.

## AI/multi-account operating model

The desired workflow supports several concurrent implementation agents while one architecture/product-control stream coordinates boundaries.

Conceptually:

```text
Architecture / Product Control
        ├── Implementation Agent A — Core/Vehicle
        ├── Implementation Agent B — Finance
        ├── Implementation Agent C — UI/Media
        └── Implementation Agent D — Search/Reporting
```

Each implementation agent must begin by reading the current `AGENTS.md`, Context Bridge, relevant architecture docs, issue/PR dependencies, and latest `main`; it must not rely on stale chat context alone.

## Acceptance criterion for the final V2 architecture

The V2 architecture is not considered development-scalable unless two or more independent implementation agents can work concurrently on reasonably separate modules with:

- separate branches and PRs,
- clear shared contracts,
- low accidental file overlap,
- deterministic integration order where dependencies exist,
- automated CI detecting regressions,
- serialized migrations and Production deploys,
- no unfinished branch influencing Production,
- and no requirement for every agent to wait idle for unrelated long-running tasks.

This requirement must be incorporated into the final Blueprint, Architecture V2 and execution roadmap during final consolidation.