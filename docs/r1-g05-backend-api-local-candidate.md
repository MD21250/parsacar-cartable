# R1 G05 backend/API local candidate

Status: local candidate for H review only. This document does not authorize or claim frontend completion, R1 acceptance, Production readiness, deployment, or remote mutation.

## Runtime boundary

- Runtime entry: `worker/index.ts`, before legacy API dispatch. It authenticates the existing hashed `parsacar_session` against an unexpired `auth_sessions` row and an active canonical `people` Subject; authorization is then resolved exclusively from the membership chain below. Unsafe cross-origin methods fail before dispatch.
- API prefix: `/api/r1/g05`.
- Canonical money source: the existing Finance Core V2 tables and derived views from migration `0034_finance_core_v2_foundation.sql`.
- Candidate migration: `0036_r1_g05_closeout_spine.sql`. The frozen donor's `0035_finance_bank_integration_seams_v2.sql` is excluded.
- Attachment bytes: the existing `BUCKET` R2 binding. A D1 intent is committed before the R2 write and remains recoverable until verified finalization. Every available attachment has a stable source key, deterministic object key, SHA-256 content hash, R2 version/ETag, event, vehicle, ownership-cycle, server-derived authorization class, and historical subject attribution.
- All fixture inputs are synthetic and use integer IRR. No bank parser or real bank source is accepted. Caller fields `sourceKind: "SYNTHETIC_PB01"`, `synthetic: true`, and `accountId` are assertions only: the server independently binds the endpoint to the active `bank`/`financial`/`IRR` account whose exact canonical provenance is `synthetic:pb01` + `synthetic_fixture` + `PB-01`, and requires the asserted ID to match.

## Authorization matrix

Authentication is resolved by the existing server session. Before any protected query, the G05 service resolves exactly one time-effective organization membership and exactly one time-effective role assignment, loads that role's grants from the canonical `authorization_role_capabilities` table, and verifies the membership's organization/object scope. Zero or multiple effective memberships/roles fail closed. Disable/revoke timestamps stop future access without deleting historical attribution.

| Capability | ROLE-MANAGEMENT | ROLE-FINANCE | ROLE-OPERATIONS | ROLE-TECH-ASSIGNED | ROLE-SELF-SERVICE |
| --- | --- | --- | --- | --- | --- |
| Read own effective G05 role | Allow | Allow | Allow | Uniform unavailable | Uniform unavailable |
| Create/correct event and task projection | Allow | Read only | Allow | Uniform unavailable | Uniform unavailable |
| Read scoped event/task projection | Allow | Allow | Allow | Uniform unavailable | Uniform unavailable |
| Upload/read operational attachment | Allow | Read only | Allow | Uniform unavailable | Uniform unavailable |
| Upload/read financial attachment | Allow | Allow | Unavailable | Uniform unavailable | Uniform unavailable |
| Create/read obligation, PB-01 fact, allocation, financial spine | Allow | Allow | Forbidden without finance payload | Uniform unavailable | Uniform unavailable |
| Create final closeout receipt | Allow | Forbidden | Forbidden | Uniform unavailable | Uniform unavailable |
| Read final closeout receipt | Allow | Allow | Forbidden | Uniform unavailable | Uniform unavailable |

For both direct negative roles, protected existing and missing resources return the same `404` body:

```json
{"error":{"code":"R1_RESOURCE_UNAVAILABLE","message":"منبع در دسترس نیست"}}
```

That response contains no finance amount, aggregate, canonical finance identifier, attachment metadata/bytes, or existence distinction.

## API contract

All JSON responses use `Cache-Control: private, no-store`. Mutating commands require an `Idempotency-Key` header. Reusing a key for a different request returns `R1_IDEMPOTENCY_KEY_REUSED`. Route authority is capability-based: Finance has Event read capability but does not have Event create or Event correct capability.

| Method and path | Purpose | Required role |
| --- | --- | --- |
| `GET /api/r1/g05/role` | Effective subject role | Management, Finance, Operations |
| `POST /api/r1/g05/events` | Create one canonical `domain_records` event, immutable recorder/performer/time envelope, canonical task/cycle/assignee link, revision 1, and three projection heads | Management, Operations |
| `POST /api/r1/g05/events/{eventId}/corrections` | Append an immutable event revision and advance the same three projection heads without changing the original recorder, performer, business date, recorded time, or task assignee | Management, Operations |
| `GET /api/r1/g05/events/{eventId}` | Current event, task, and projection heads | Management, Finance, Operations |
| `POST /api/r1/g05/events/{eventId}/attachments` | Resume/create a D1 intent, store and verify R2 bytes, then atomically finalize hashed D1 metadata | Capability for the event's server-derived class |
| `GET /api/r1/g05/attachments/{id}/metadata` | Authorized attachment metadata | Inherited class |
| `GET /api/r1/g05/attachments/{id}/content` | Authorized attachment bytes | Inherited class |
| `POST /api/r1/g05/finance/obligations` | Create a Finance Core V2 obligation linked to event, cycle, party, and optional evidence | Management, Finance |
| `POST /api/r1/g05/finance/bank-facts` | Create a Finance Core V2 bank fact only against the server-bound authoritative synthetic PB-01 account | Management, Finance |
| `POST /api/r1/g05/finance/allocations` | Allocate an effective bank fact to an effective obligation within both residuals | Management, Finance |
| `GET /api/r1/g05/cycles/{cycleId}/operational-summary` | Non-financial vehicle/event/task state | Management, Finance, Operations |
| `GET /api/r1/g05/cycles/{cycleId}/financial-spine` | One canonical evidence trace and derived totals | Management, Finance |
| `POST /api/r1/g05/cycles/{cycleId}/closeout` | Material-finance gate and immutable closeout receipt | Management |
| `GET /api/r1/g05/cycles/{cycleId}/closeout-receipt` | Read the immutable receipt | Management, Finance |

Event creation requires explicit `occurredOn` and canonical `performerSubjectId`; the recorder is always the authenticated Subject. `assigneeSubjectId` is stored as a separate canonical task identity and defaults to the performer when omitted. The read model returns `recorderSubjectId`, `performerSubjectId`, `businessOccurredOn`, the immutable initial `recordedAt`, current `revisionActorSubjectId`/`revisionRecordedAt`, and `task.assigneeSubjectId`; a legacy full-name assignee is display-only. Event correction requires `expectedRevision` and `correctionReason`; exact retry returns the same current event without creating a revision, task, or projection duplicate. Attachment sensitivity is derived from the canonical event type (`financial` for an economic event, otherwise `operational`). `X-Authorization-Class` is only an optional assertion and any mismatch, including a downgrade attempt, is rejected. Closeout requires explicit `closedOn`; no business date is inferred from request time.

The supported obligation types are:

- `vehicle_acquisition` → payable acquisition cost;
- `direct_installed_part` → payable direct cost, with a financial attachment from the exact event/vehicle/cycle;
- `vehicle_sale` → receivable effective sale revenue.

Transport idempotency is separate from business-fact identity. The server derives `economicSourceIdentity` only from canonical facts: acquisition and sale use the ownership-cycle/economic-role pair, while direct installed-part cost uses the Inventory movement identity. Database unique constraints enforce one acquisition and one sale source per frozen G05 cycle and prevent one installed Inventory movement from producing multiple direct-cost effects. An alternate key, changed source label, or changed amount cannot create a second effect. PB-01 source identity is likewise derived from the authoritative account canonical identity plus exact synthetic source reference and is enforced by Finance Core V2's database source guards.

Settlement is never a caller-supplied amount or flag. It is derived from effective Finance Core V2 allocations and reversals, whose database guards reject allocation beyond either effective bank-fact or obligation residual. The financial spine exposes the canonical economic-source identity, effective obligation, allocation, bank-fact residual, Party identity/contextual role/balance, direct-part inventory movement/effect, evidence hash, and source identifiers used to recompute each total from the same canonical facts.

## Attachment recovery and integrity

Attachment creation uses a durable `pending_r2 → available` state machine. An R2 write failure leaves a queryable pending intent; loss of the D1 finalize response or a D1 finalize failure is resumed by retrying the exact idempotency key and bytes. A deterministic already-valid R2 object is verified and reused rather than rewritten. The reconciliation view reports the required recovery action for every intent.

Finalization records the R2 version, ETag, object size, custom source/hash metadata, and SHA-256 checksum. Metadata reads, byte reads, Financial Spine reads, and closeout all fetch the current R2 object and recompute its byte hash. Missing or altered bytes fail closed and are never served or accepted as financial evidence.

## Closeout gate and receipt

Closeout is blocked when any material linked obligation is unsettled, a direct installed-part cost lacks its exact financial evidence, a cycle-attributed canonical obligation lacks a G05 event trace, or any involved bank fact has a non-zero residual. A successful command:

1. hashes the complete financial-spine snapshot;
2. inserts one immutable receipt for the ownership cycle;
3. closes the cycle with the caller-supplied business date;
4. appends a finance audit event.

The ownership-cycle unique constraint and immutable triggers prevent a second receipt or mutation. The receipt insert has a database-side current-state predicate that rechecks completeness and all snapshotted totals inside the same D1 batch; an interleaved finance mutation therefore aborts the close. After close, ordinary obligation-cycle links, G05 finance links/allocations, event revisions, attachment intents, and inventory-cycle links are rejected by database triggers. An exact retry resolves the immutable receipt by the stable command fingerprint before recomputing mutable state, returns the same identity, and creates no new economic effect.

## Frozen synthetic proof

The focused integration test recomputes profit independently from the effective canonical obligations:

```text
1,300,000,000 IRR effective sale revenue
- 1,000,000,000 IRR acquisition cost
-    20,000,000 IRR evidenced direct installed-part cost
=   280,000,000 IRR vehicle profit
```

The test also proves zero obligation, Party, and bank-fact residuals; exact direct-cost linkage through vehicle, cycle, Event, attachment, obligation, inventory movement, allocation, and settlement; attachment byte/hash equality and failure recovery; correction retry projection uniqueness; a blocked premature close; atomic-fresh successful one-receipt close; post-close mutation denial; exact retry identity; membership disable/revocation with historical attribution; and negative existence-equivalence probes at the actual Worker session boundary.
