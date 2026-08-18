# Partnership and Workflow Rules

## Scope

Partnership belongs to **Ownership Cycle**, not Vehicle Asset for its entire lifetime. The same VIN can be non-partnered in one cycle and partnered with different people/percentages in a later cycle.

## Intake workflow

1. Authorized intake user creates/registers the vehicle/cycle.
2. Vehicle remains operationally active.
3. Partnership review starts as pending for Position `partnership_reviewer`.
4. Current Parsacar configuration maps this Position to Mobin; code must not hard-code that person.
5. Reviewer declares `not_partnered` or `partnered`.
6. If partnered, canonical Parties and exact ownership percentages are selected.
7. Active approved percentages must total exactly 100%.
8. Reviewer can add manager-facing note/question.
9. Submit routes approval to Position `general_manager` (current Parsacar occupant: Pejman).
10. Manager approves or requests correction with reason.
11. Rejection/correction creates urgent review work for `partnership_reviewer`.
12. Vehicle remains active even while partnership review is unresolved.
13. Settlement/distribution dependent on partnership cannot be finalized from an invalid/unapproved version.

## Data principles

- Partner names are not free-text accounting keys; use canonical Party IDs.
- Approved history is immutable; material edit creates a revision/new approval cycle.
- Duplicate partner in same active revision is invalid.
- `not_partnered` cannot have active partner rows.
- Percent uses fixed precision; no floating-point ambiguity.
- Audit actor/time/before/after/reason for submit/approve/reject/revise.

## Workflow engine principles

Workflows must route to Position/Capability/Queue, not named users.

Every auto-created Task/Notification needs idempotency so Retry or double submit does not create duplicates.

Workflow state and Vehicle operational state are separate. A review warning may block a settlement action without making the Vehicle disappear from daily operations.

## Reusable installation

Positions, approval route, thresholds and enabled partnership module should be configuration per installation. A customer installation can disable partnership or assign other Position occupants without changing core source.