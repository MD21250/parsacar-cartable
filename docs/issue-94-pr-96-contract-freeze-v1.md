# Issue #94 / PR #96 — Party / Event / Money / Time Contract Freeze V1

Date: 2026-08-18
Status: Integrator decision; schema-free V1 contract
Contract identifier: `party-event-money-time.v1`

## Authority and scope

This document records the Integrator decision that resolves the open contract questions
identified by the Issue #94 slice-1 audit. The executable reference is
`src/contracts/party-event-money-time-v1.js` and its tests. This freeze defines boundary
semantics, not persistence layout. It adds no migration, performs no backfill, changes no
runtime route and authorizes no Production action.

V1 is intentionally narrow. Vehicle/cycle references remain owned by #77 and capability
authorization/temporal assignment remains owned by #95. Finance V2, Provider Ledger,
Inventory V2, Partnership, Payroll, Tax/VAT and Reporting implementation remain locked.

## Frozen decisions

### 1. Party is not an authentication subject

- `partyId` identifies the canonical business person/organization.
- `authSubjectId` identifies a login/session principal and is not accepted inside a
  canonical Party reference.
- An Actor assignment may carry both references for traceability, but no equality,
  existence or role is inferred between them.
- Names and labels may be captured as evidence/display snapshots; they are not identity.

### 2. Actor roles are independent and explicit

V1 roles are `recorder`, `performer`, `payer`, `recipient`, `approver`, `reviewer`,
`assignee`, `custodian`, and `counterparty`. Each assignment names its role and Party.
One role does not default to another: recorder is not implicitly performer or payer.
Multiple roles may point to the same Party only through separate explicit assignments.

### 3. Canonical Money is integer Rial

- Canonical representation is `{ amountRial, currency: "IRR" }`.
- Boundary input must explicitly declare `currency: "IRR"` and `inputUnit` as `RIAL` or
  `TOMAN`; Toman converts exactly by multiplying the integer by 10.
- Floating point, formatted strings and implicit units are rejected.
- V1 amount is a non-negative safe integer. Economic direction/classification is a
  separate domain field and must not be encoded by a negative amount.

### 4. Business time is Asia/Tehran

- The installation business timezone frozen for Parsacar is `Asia/Tehran`.
- `recordedAt` is always an offset-aware instant and is distinct from occurrence.
- Occurrence precision is explicit: either an offset-aware `instant`, or a calendar
  `date` with `localDate` and the business timezone.
- A date-only source stays date-only. Midnight/noon/current time must not be invented.
- Jalali remains presentation; canonical boundary dates use ISO Gregorian notation.

### 5. Critical commands are idempotent

- Every critical command carries a stable `idempotencyKey` and `commandType`.
- Same key plus same request fingerprint returns the stored result as a replay.
- Same key plus a different fingerprint fails with `IDEMPOTENCY_KEY_REUSED` (HTTP 409).
- Persistence, retention and transaction placement for idempotency records are deferred
  to the implementation slice; this contract forbids “best effort” duplicate writes.

### 6. Updates use optimistic revision semantics

- Updates require a non-negative integer `expectedRevision`; creates do not invent one.
- If current and expected revisions differ, the service returns `STALE_REVISION` with
  HTTP 409 and both revision values. It does not silently overwrite or auto-merge.
- Authorization is evaluated independently and before returning sensitive current state.

## Machine-readable failure contract

Contract failures expose `code`, HTTP-oriented `status`, message, and optional safe
`details`. Stable V1 codes tested here include:

- `PARTY_AUTH_SUBJECT_CONFLATED`
- `ACTOR_ROLE_UNSUPPORTED`
- `MONEY_CURRENCY_REQUIRED`, `MONEY_UNIT_REQUIRED`, `MONEY_AMOUNT_INVALID`
- `TIMEZONE_UNSUPPORTED`, `OCCURRED_TIME_INVENTED`, `RECORDED_AT_INVALID`
- `IDEMPOTENCY_KEY_REQUIRED`, `IDEMPOTENCY_KEY_REUSED`
- `EXPECTED_REVISION_REQUIRED`, `STALE_REVISION`

Runtime/API adapters may translate messages for Persian UI, but codes and semantics must
remain stable for Web and future clients.

## Compatibility and implementation gate

Legacy strings such as `counterparty`, `supplier_name`, `performed_by` and `created_by`
are compatibility evidence only. At the adapter/cutover boundary, legacy `created_by`
maps to the explicit `recorder` role; it never creates a canonical `creator` role and
never implies performer, payer or another role. An adapter may preserve legacy strings
alongside canonical IDs; it must not silently create or merge a Party. Ambiguous legacy
values go to review.

Before an active writer adopts V1, its implementation PR must prove:

1. server-side authorization and audit;
2. explicit Party/Actor mapping or a blocked/review state;
3. exact Money conversion and Time precision preservation;
4. transactional idempotency replay/conflict behavior;
5. optimistic revision conflict behavior for updates;
6. parity with the legacy endpoint where the endpoint remains an adapter.

Schema ownership, migration numbering, backfill policy and writer cutover remain separate
Integrator decisions. No migration is authored in this milestone.
