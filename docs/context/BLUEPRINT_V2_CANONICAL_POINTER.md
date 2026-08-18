# Parsacar V2 — Canonical Architecture Pointer

> **Status:** CANONICAL ON `main` after controlled promotion.
>
> This pointer defines the design-authority order for Parsacar implementation. It prevents older working notes, legacy context, current runtime shortcuts, or implementation agents from silently redefining confirmed business/data/financial rules.

## Primary design authority

For domains covered by V2, read and follow these in order:

1. `docs/context/PARSACAR_UNIFIED_BUSINESS_DATA_FINANCIAL_BLUEPRINT_V2.md`
2. `docs/context/PARSACAR_V2_IMPLEMENTATION_GAP_AND_EXECUTION_MAP.md`

The large Blueprint and Execution Map were originally consolidated on the controlled architecture branch. Their historical header text mentioning that branch records their origin; **this pointer supersedes that status metadata once this promotion PR is merged to `main`**.

## Relationship to existing Context Bridge

`AGENTS.md`, `docs/context/START_HERE_FOR_AI.md`, `ARCHITECTURE_V2.md`, `DECISIONS_AND_NON_NEGOTIABLES.md`, `BUSINESS_RULES.md`, and other Context Bridge files remain required context.

Where they do not conflict with V2, they continue to apply. Where an older/existing context rule conflicts with a domain rule explicitly consolidated in the V2 Blueprint, the V2 Blueprint wins unless a later explicit Product/Business decision supersedes it.

## Current foundation checkpoint at promotion time — 2026-08-18

The following shared-foundation work has already been merged to `main` before this promotion:

- PR #77 — Vehicle Asset / VIN / Temporal Plate / Ownership Cycle foundation
- PR #95 — Role / Position / Capability / Authorization foundation seam
- PR #96 — Party / Event / Money / Time Contract Freeze V1

This checkpoint is implementation history, not permission to deploy. In particular, authored migrations and new foundations are **not** assumed to exist in Production until a separate controlled release receipt proves that they were applied.

## Historical provenance

The branch `docs/unified-blueprint-working-notes-20260817` remains historical design provenance. Its exploratory notes, decision register, partnership working notes, legacy-backfill audits, errata, and parallel-governance working document are **not independent implementation authorities** when they conflict with the promoted V2 Blueprint.

Do not merge that historical branch wholesale merely because this pointer was promoted.

## Precedence

1. later explicit Product/Business decision that is clearly recorded
2. this canonical pointer + consolidated V2 Blueprint
3. V2 Implementation Gap & Execution Map
4. compatible current Context Bridge / architecture / business-rule documents
5. historical working notes and exploratory material
6. current code behavior when it conflicts with a higher authority (such conflict must be reported and remediated, not treated as truth)

## Safety boundary

Promotion of documentation to `main` does **not** authorize:

- Production deploy
- Production D1/R2 write
- migration execution
- seed/backfill/simulation
- destructive data action
- bypassing branch → PR → CI → controlled merge → separately approved Production release

If an implementation task exposes a real contradiction between V2 and a later confirmed business decision, stop that semantic change, document the conflict, and return it to Product/Business Authority instead of guessing.
