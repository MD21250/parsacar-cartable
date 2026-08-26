# R1 G05 Frontend Traceability Map — bounded vertical slice

## 1. Authority and boundary

This map is derived from the nine byte-frozen product/UX/candidate/backend authorities:

| Authority | Byte length | Raw SHA-256 |
|---|---:|---|
| `R1_PRODUCT_CONTRACT_V1_1_EXACT_FROZEN_BYTES.md` | 71,665 | `85a1275b8c2c996643533018a1cbe282e035e3acd36358e2220f3f621f50308b` |
| `H_CONTROL_DECISION_R1_PRODUCT_CONTRACT_V1_1.md` | 7,003 | `b804d8dd06438eaa12798e8fe877fa6a799cac5ea41315b66e3adac80bdb7d9a` |
| `R1_DASHBOARD_UX_SPEC_V1_2_EXACT_FROZEN_BYTES.md` | 137,316 | `15c9bdbf5f39794f6d85bf4d1ded41d10e6ec2a08b1ff194a58b04ee2ccb9f0d` |
| `H_CONTROL_DECISION_R1_DASHBOARD_UX_V1_2.md` | 8,360 | `ee20d6a098cae3dcccfe945088dd25b08dbe2e485a1371fa12c4e94496485021` |
| `H_CONTROL_DECISION_R1_CANDIDATE_AND_VERTICAL_SLICE_V1.md` | 24,419 | `afec761651d063fbd0c90cffcc292116a191526642c95526be9c1ba93ef87222` |
| `H_CONTROL_DECISION_R1_G05_BACKEND_API_CANDIDATE_V3.md` | 18,973 | `ea4d99debe3ab7fb43ef6e00851ebbf085779f944953077a3dd9e5885cd2caba` |
| `H_CONTROL_DECISION_R1_G05_FRONTEND_CANDIDATE_V1.md` | 36,439 | `b37fa0acd03ef4f614bdb3667996ce8f15a6398929569bb98ef42a9e5ccfb41d` |
| `H_CONTROL_DECISION_R1_G05_REMEDIATION_ROUTE_V1.md` | 26,161 | `55e5bcd2679178db03a0eb57f4aa97a51a83f605079c2e330a0e462e4dd31fd5` |
| `H_CONTROL_DECISION_R1_G05_BACKEND_SEAM_V4.md` | 26,393 | `2ec2b72c7d9423ae85ac3bcfaa1805501072b33e747dab7668a7914070b548f4` |

Frozen Backend Seam V4 consumed by this frontend: `28dcbe20a1970ed0dba656f2860866adf631a8b8`
(tree `a1076f7e7bea58bf8605e30da55d61d4833c9aba`; sole parent
`5cbdd86d28d66f5778f78bb291e02ff387da6a1f`; frozen main ancestor
`cc309cf246eaf5615c4337893d0c3f33658c7e88`). Frontend V1 is a read-only donor and is
not an ancestor.

The frontend is a **read/command consumer** of the frozen backend contract in
`src/r1-g05-closeout-spine.js` mounted by `worker/index.ts`. This candidate changes **no**
backend semantics, no migration `0036`, no authorization rule, no finance rule, no
attachment rule, no Financial Spine rule and no closeout rule.

Only the bounded G05 vertical slice is implemented. **All 54 Dashboard components are not
implemented**: 26 stable component IDs are in scope and 28 are explicitly excluded with a
reason in §6. 26 + 28 = 54, matching the frozen catalog equality independently confirmed by
H (`§7.4 = §7.5 = §7.6 = 54` IDs).

## 2. Authorization model actually implemented

The normative chain stays exactly where the frozen artifacts put it:

```
Organization Membership → Role Assignment → canonical Role Capabilities
→ Object / Data Scope → Backend Enforcement
```

Frontend rules enforced by this candidate:

- **UI visibility is not authorization.** Every protected value and every command is
  produced by the frozen API. No frontend branch grants access.
- The frontend reads **one** backend-declared role from `GET /api/r1/g05/role`. It performs
  **no** client-side union of roles, capabilities or scopes and **no** precedence guess
  (UX §16.2 rejection conditions #27, #28).
- The role→capability table in `public/r1-g05-view-model.js` is a **display mirror** of the
  frozen backend contract. It decides only which affordances are *offered*; the backend
  remains the sole authority and every command is re-authorized server-side.
- No personal name, email, username, employee ID or fixed Subject ID appears in any route,
  component ID, role, capability, condition or business rule (UX §0.1, §16.2 #24).
  Subjects are rendered only as opaque backend-supplied identifiers.
- Page reachability (`src/worker-v18.js`) is **authentication-only** for the G05 page. It
  carries no persona allowlist. This is frontend delivery wiring, not an authorization
  control; see §7.

Roles enabled by the frozen backend slice: `ROLE-MANAGEMENT`, `ROLE-FINANCE`,
`ROLE-OPERATIONS`. `ROLE-TECH-ASSIGNED` and `ROLE-SELF-SERVICE` are **not enabled**; a
Subject resolving to either — or to no single effective membership/role — lands on
`PG-FORBID-001` with no target echo.

Backend role identifiers (frozen `R1_G05_ROLES` values): `ROLE-MANAGEMENT`,
`ROLE-FINANCE`, `ROLE-OPERATIONS`, `ROLE-TECH-ASSIGNED`, `ROLE-SELF-SERVICE`.
The JavaScript object keys (`MANAGEMENT`, `FINANCE`, `OPERATIONS`, `TECH_ASSIGNED`,
`SELF_SERVICE`) are never treated as runtime role values.

## 3. Frozen Backend Seam V4 endpoint / capability inventory consumed

| # | Endpoint (frozen) | Method | Backend capability guard | Read model / command result |
|---|---|---|---|---|
| E1 | `/api/r1/g05/role` | GET | `r1.g05.access` (effective membership + single role assignment) | `{role, subjectId, membershipId, organizationId}` |
| E2 | `/api/r1/g05/events` | POST | `r1.g05.event.create` (+ `r1.g05.event.assign_any` for other performers) | `{event, idempotentReplay}` |
| E3 | `/api/r1/g05/events/{id}/corrections` | POST | `r1.g05.event.correct` | `{event, idempotentReplay}` |
| E4 | `/api/r1/g05/events/{id}` | GET | `r1.g05.event.read` | `{event}` |
| E5 | `/api/r1/g05/events/{id}/attachments` | POST | `r1.g05.event.read` + class-derived `attachment.*.write` | `{attachment}` |
| E6 | `/api/r1/g05/attachments/{id}/metadata` | GET | class-derived `attachment.operational.read` / `attachment.financial.read` | `{attachment}` |
| E7 | `/api/r1/g05/attachments/{id}/content` | GET | class-derived `attachment.*.read` | raw bytes, `ETag: "<sha256>"` |
| E8 | `/api/r1/g05/finance/obligations` | POST | `r1.g05.finance.write` | request echoes E12 `actionContext.obligationCreate.precondition` as `expectedDecision`; result `{obligation, decisionInvalidation}` |
| E9 | `/api/r1/g05/finance/bank-facts` | POST | `r1.g05.finance.write` | request echoes E12 `actionContext.syntheticPb01BankFactCreate.precondition`; result `{bankFact, decisionInvalidation}` |
| E10 | `/api/r1/g05/finance/allocations` | POST | `r1.g05.finance.write` | request echoes E12 `allocationCreate.precondition` and selected `allocationCandidateRef`; result carries both residuals and `decisionInvalidation` |
| E11 | `/api/r1/g05/cycles/{id}/operational-summary` | GET | `r1.g05.event.read` | `{schemaVersion:"r1-g05-operational-summary-v1", summary}` |
| E12 | `/api/r1/g05/cycles/{id}/financial-spine` | GET | `r1.g05.finance.read` | V4 `{readContractVersion, decisionContext{asOf,stateRevision,snapshotId,object,authorization,readIntegrity,businessReadiness,closeoutReadiness}, totals, trace, actionContext}` |
| E13 | `/api/r1/g05/cycles/{id}/closeout` | POST | `r1.g05.closeout.create` | request echoes E12 `actionContext.closeout.precondition`; result `{receipt, idempotentReplay, decisionInvalidation}` |
| E14 | `/api/r1/g05/cycles/{id}/closeout-receipt` | GET | `r1.g05.finance.read` | `{receipt}` |

Object/data scope (`requireObjectScope`) is applied by the backend after authentication and
before any protected read or write; it answers `R1_RESOURCE_UNAVAILABLE` (404) identically
for an existing-but-forbidden and a nonexistent target. Every mutating command requires an
`Idempotency-Key` transport header, which is separate from business-fact identity
(`economicSourceIdentity` is derived server-side and never sent by the frontend).

## 4. UX capability reference → frozen backend capability

The UX specification declares its `CAP-*` identifiers as `REQUIRED / UNKNOWN` at the runtime
layer. This candidate binds them to the frozen backend identifiers as follows and to nothing
else:

| UX capability reference | Frozen backend capability | Binding note |
|---|---|---|
| `CAP-DASH-MANAGEMENT-READ` | `r1.g05.access` + `r1.g05.finance.read` | Management landing needs access and gate/spine read |
| `CAP-DASH-FINANCE-READ` | `r1.g05.access` + `r1.g05.finance.read` | Finance landing |
| `CAP-GENERAL-FINANCE-READ` | `r1.g05.finance.read` | All protected monetary reads |
| `CAP-FINANCIAL-SPINE-READ` | `r1.g05.finance.read` | Spine trace read (E12) |
| `CAP-PARTY-BALANCE-READ` | `r1.g05.finance.read` | Party residual columns of E12 only |
| `CAP-INVENTORY-RECONCILIATION-READ` | `r1.g05.finance.read` | Inventory-effect columns of E12 only |
| `CAP-FINANCE-ACTION` | `r1.g05.finance.write` | E8/E9/E10 |
| `CAP-OPERATIONS-WORK-WRITE` | `r1.g05.event.create` / `r1.g05.event.correct` | E2/E3 |
| `CAP-OWNERSHIP-CYCLE-READ`, `CAP-EVENT-TASK-READ` | `r1.g05.event.read` | E4/E11 |
| `CAP-ATTACHMENT-METADATA-READ` | `r1.g05.attachment.{operational,financial}.read` | E6 |
| `CAP-ATTACHMENT-BYTES-READ` | `r1.g05.attachment.{operational,financial}.read` | E7, separately requested |
| `CAP-CLOSEOUT-GATE-READ` | `r1.g05.finance.read` | Gate inputs come from E12/E14 |
| `CAP-CLOSEOUT-EXECUTE` | `r1.g05.closeout.create` | E13 |

No new capability is invented; the frontend never sends a capability claim.

## 5. In-scope bounded subset — 26 stable component IDs

State letters follow UX §7.1: `L` loading, `E` empty, `R` error, `S` stale, `P` partial,
`F` forbidden; `Rdy` denotes the authorized success render. Retry is attached to every `R`
state. `ATT` denotes the attachment-integrity state required by Product Contract §12.6–7.
`COR` is the non-destructive correction state (immutable envelope plus new revision), and
`CLS` is the closeout state (fresh gate, blocked result, or immutable receipt). These states
are rendered only where the row's source model and capability make them applicable.

### 5.1 Pages (9)

| Component ID | Role (backend-declared) | Permitted action in this slice | Endpoint(s) | Capability | Source read model | Required states |
|---|---|---|---|---|---|---|
| `PG-MGT-001` | `ROLE-MANAGEMENT` | Open the highest-priority authorized closeout/profit queue | E1, E11, E12, E14 | `r1.g05.access`, `r1.g05.finance.read` | role envelope + operational summary + V4 decision-bound financial spine + closeout receipt | `SP-PAGE`: L, E, R, S, P, F, Rdy, CLS |
| `PG-FIN-001` | `ROLE-FINANCE`; `ROLE-MANAGEMENT` with finance read | Open the highest-risk finance item | E1, E12 | `r1.g05.access`, `r1.g05.finance.read` | financial spine v2 totals + trace rows | `SP-PAGE`: L, E, R, S, P, F, Rdy |
| `PG-OPS-001` | `ROLE-OPERATIONS`; `ROLE-MANAGEMENT` within granted oversight | Continue or record permitted work | E1, E11 | `r1.g05.access`, `r1.g05.event.read` | operational summary v1 | `SP-PAGE`: L, E, R, S, P, F, Rdy, COR |
| `PG-CYC-001` | Role-filtered by backend object scope | Open next permitted event/gate | E11 (+ authorized E12) | `r1.g05.event.read` (+ `r1.g05.finance.read`) | operational summary v1 `{ownershipCycleId, vehicleId, vehicleName, cycleStatus, currentEvent}` | `SP-PAGE`: L, E, R, S, P, F, Rdy |
| `PG-EVENT-001` | Role/object-filtered | Perform permitted event action or inspect source | E4 (+ E2/E3 when permitted) | `r1.g05.event.read` (+ `.create`/`.correct`) | canonical event envelope + task + projections | `SP-PAGE`: L, E, R, S, P, F, Rdy |
| `PG-ATT-001` | Source-authorized + attachment class grant | Explicitly view authorized bytes | E6, then E7 on explicit action | `r1.g05.attachment.{class}.read` | attachment metadata (id, hash, uploader Subject, timestamps, source link, availability) | `SP-ATT`: L, E, R, S, P, F, ATT, Rdy |
| `PG-FTRACE-001` | `ROLE-FINANCE`; `ROLE-MANAGEMENT` with finance read | Inspect the first unresolved/mismatched stage | E12 | `r1.g05.finance.read` | financial spine v2 (`completeness`, `totals`, `trace`) | `SP-TRACE`: L, E, R, S, P, F, Rdy |
| `PG-CLOSE-001` | `ROLE-MANAGEMENT` with closeout execute | Review and submit the idempotent close command | E12, E13, E14 | `r1.g05.finance.read`, `r1.g05.closeout.create` | spine completeness/totals + immutable receipt | `SP-PAGE` + `SP-ACTION`: L, E, R, S, P, F, Rdy, CLS |
| `PG-FORBID-001` | Any authenticated Subject after a denied/ambiguous decision | Return to the Subject's own role landing | none (rendered from the denial itself) | none | no protected source entity | `SP-PAGE`: F only, with safe correlation reference |

`PG-FORBID-001` contains exactly the five permitted elements of UX §8.6: the title
`دسترسی به این بخش مجاز نیست`, a neutral explanation, a safe correlation reference derived
from a page-local request counter (never from a target ID), one return-to-landing action and
an optional session action. It contains no target name, route label, record type, amount,
count, attachment name/hash, Party/vehicle identifier, existence word, or existence-dependent
visual difference.

### 5.2 Components (17)

| Component ID | Role | Permitted action | Endpoint(s) | Capability | Source read model field(s) | Required states |
|---|---|---|---|---|---|---|
| `MGT-Q-CLOSE-001` | `ROLE-MANAGEMENT` | Review top-priority cycle | E12, E14 | `r1.g05.finance.read` | `completeness`, `totals.unresolvedMaterialCount`, `totals.evidenceGapCount`, `totals.inventoryEffectGapCount`, `totals.partyBalanceResidualRial`, `totals.pendingAttachmentCount`, `totals.untracedFinanceCount`, `totals.bankFactResidualRial`, receipt presence | `SP-FIN`: L, E, R, S, P, F, Rdy, CLS |
| `MGT-C-PROFIT-001` | `ROLE-MANAGEMENT` with finance read | Trace profit inputs | E12 | `r1.g05.finance.read` | totals plus V4 `asOf`, read contract, state revision, snapshot, object and authorization decision | `SP-FIN`: L, E, R, S, P, F, Rdy |
| `FIN-Q-OBL-001` | `ROLE-FINANCE` (read/write); `ROLE-MANAGEMENT` read only | Select only canonical event/Party/evidence/inventory candidates from `obligationCreate`; echo its exact precondition | E12 read, E8 command | `r1.g05.finance.read`, `r1.g05.finance.write` | V4 action canonical candidates + trace + `{obligation,decisionInvalidation}` | `SP-FIN` + `SP-ACTION`: L, E, R, S, P, F, Rdy |
| `FIN-Q-BANK-001` | `ROLE-FINANCE` (read/write); `ROLE-MANAGEMENT` read only | Create only the server-declared synthetic PB-01 account/direction and echo `syntheticPb01BankFactCreate.precondition` | E12 read, E9 command | `r1.g05.finance.read`, `r1.g05.finance.write` | V4 canonical account/directions + trace + `{bankFact,decisionInvalidation}` | `SP-FIN` + `SP-ACTION`: L, E, R, S, P, F, Rdy |
| `FIN-Q-ALLOC-001` | `ROLE-FINANCE` (write); `ROLE-MANAGEMENT` read only | Select one V4 same-snapshot candidate; display both residuals and proposed amount; echo exact `candidateRef` and `expectedDecision` | E12 read, E10 command | `r1.g05.finance.read`, `r1.g05.finance.write` | candidate Bank Fact/obligation IDs, both residuals, max, snapshot, revision and `{allocation,decisionInvalidation}` | `SP-FIN` + `SP-ACTION`: L, E, R, S, P, F, Rdy |
| `OPS-A-EVENT-001` | `ROLE-OPERATIONS` in permitted object scope | Submit idempotent event command/correction | E2, E3, E4 | `r1.g05.event.create`, `r1.g05.event.correct` | event `revision`, `businessOccurredOn`, `recordedAt`, `recorderSubjectId`, `performerSubjectId`, `task.assigneeSubjectId` | `SP-ACTION`: L, E, R, S, P, F, Rdy, COR |
| `CYC-T-TIMELINE-001` | Role-filtered | Open source Event/Task | E11, E4 | `r1.g05.event.read` | summary `currentEvent{id,revision,title,status,task}`, event `projections[]` (`vehicle_dossier`, `ownership_cycle`, `yearbook`) | `SP-OPS`: L, E, R, S, P, F, Rdy |
| `EVENT-D-CORE-001` | Role/object-filtered | Take only role-permitted source action | E4 | `r1.g05.event.read` | full event envelope incl. `correctionReason`, `revisionActorSubjectId`, `revisionRecordedAt` | `SP-OPS`: L, E, R, S, P, F, Rdy |
| `ATT-D-EVID-001` | Source-authorized + `P-ATT` | View/download authorized bytes after an explicit action | E6, E7 | `r1.g05.attachment.{class}.read` | `contentSha256`, `createdBySubjectId`, `createdAt`, `sourceKind`, `sourceId`, `authorizationClass`, `availabilityState`, `r2Version`, `r2Etag` | `SP-ATT`: L, E, R, S, P, F, ATT, Rdy |
| `FTR-B-SPINE-001` | `ROLE-FINANCE`; `ROLE-MANAGEMENT` with finance read | Jump to the first incomplete stage | E12 | `r1.g05.finance.read` | stage existence derived from trace canonical IDs + `completeness` | `SP-TRACE`: L, E, R, S, P, F, Rdy |
| `FTR-T-COST-001` | `ROLE-FINANCE`; `ROLE-MANAGEMENT` with finance read | Inspect formula input | E12 | `r1.g05.finance.read` | `totals.*Rial` + contributing trace rows by `economicRole` | `SP-TRACE`: L, E, R, S, P, F, Rdy |
| `FTR-T-OBL-001` | `ROLE-FINANCE`; `ROLE-MANAGEMENT` with finance read | Inspect obligation lineage | E12 | `r1.g05.finance.read` | trace obligation columns + `economicSourceIdentity` | `SP-TRACE`: L, E, R, S, P, F, Rdy |
| `FTR-T-BANK-001` | `ROLE-FINANCE`; `ROLE-MANAGEMENT` with finance read | Inspect bank disposition | E12 | `r1.g05.finance.read` | trace bank columns + `direction` | `SP-TRACE`: L, E, R, S, P, F, Rdy |
| `FTR-T-PARTY-001` | `ROLE-FINANCE`; `ROLE-MANAGEMENT` with finance read | Inspect Party balance | E12 | `r1.g05.finance.read` | trace `partyId`, `canonicalPartyRole`, `contextualPartyRole`, `partyBalanceRial` | `SP-TRACE`: L, E, R, S, P, F, Rdy |
| `FTR-T-INV-001` | `ROLE-FINANCE`; `ROLE-MANAGEMENT` with finance read | Inspect movement lineage | E12 | `r1.g05.finance.read` | trace `inventoryMovementId`, `inventoryItemId`, `inventoryItemName`, `inventoryMovementType`, `inventoryQuantityEffect` | `SP-TRACE`: L, E, R, S, P, F, Rdy |
| `FTR-D-EVID-001` | `ROLE-FINANCE`; `ROLE-MANAGEMENT` with finance read | Inspect evidence | E12, E6 | `r1.g05.finance.read`, attachment read | trace `evidenceAttachmentId`, `evidenceContentSha256`, `economicSourceIdentity`, business/recorded dates | `SP-TRACE`/`SP-ATT`: L, E, R, S, P, F, ATT, Rdy |
| `CLOSE-G-GATE-001` | `ROLE-MANAGEMENT` with closeout execute | Submit only when V4 `actionContext.closeout.enabled` and exact precondition validate on a complete current read | E12, E13, E14 | `r1.g05.finance.read`, `r1.g05.closeout.create` | V4 closeout readiness/blockers/precondition + immutable receipt `financialSnapshotHash` | `SP-FIN` + `SP-ACTION`: L, E, R, S, P, F, Rdy, CLS |

### 5.3 Mandatory value-disclosure rule applied to every monetary render

Per Product Contract §11 and UX §16.1 #4, no monetary value renders without **all** of:

- integer IRR amount plus the explicit unit `ریال` (bidi-isolated);
- the derivation formula;
- `as_of` from authoritative Backend `decisionContext.asOf` for an open cycle (or immutable receipt `createdAt` after close); browser receipt time is transport metadata only and never a freshness decision;
- read-model / query version (`schemaVersion`, e.g. `r1-g05-financial-spine-v2`);
- completeness (`complete` / otherwise);
- contributing canonical identifiers;
- evidence references (`evidenceAttachmentId` / `evidenceContentSha256`);
- a working drill-down into `PG-FTRACE-001`.

If any element is absent the value renders as **unavailable or partial — never as zero,
settled, ready or "no blocker"** (UX §16.2 #5). The G-05 expected arithmetic
`1,300,000,000 − 1,000,000,000 − 20,000,000 = 280,000,000` IRR is displayed as the backend
value **and** as an independent recomputation of the same frozen formula; a mismatch marks
the value unavailable instead of choosing a winner.

### 5.4 Non-leakage rule applied to every denial

`R1_CAPABILITY_FORBIDDEN` (403) and `R1_RESOURCE_UNAVAILABLE` (404) both clear every
protected region, drop any protected cached body, and render the identical
`PG-FORBID-001` view. The denial text is byte-identical regardless of the requested target
and regardless of whether the target exists. It contains no amount, count, aggregate,
canonical finance identifier, attachment metadata or bytes, filter hint, or existence
distinction, and no protected identifier is written to the URL, page title or breadcrumb.

### 5.5 Attachment integrity state

`ATT-D-EVID-001` / `PG-ATT-001` never render bytes implicitly. Metadata and bytes are
separately requested. After an explicit byte request the frontend recomputes SHA-256 over the
received bytes and compares it with both the metadata `contentSha256` and the response
`ETag`. On any mismatch, or on backend `R1_ATTACHMENT_INTEGRITY_FAILED`, the component enters
the attachment-integrity failure state, discards the bytes without creating a preview or
object URL, and offers retry only. `availabilityState: "pending_r2"` renders as pending
recovery, never as available.

For upload transport, the client computes SHA-256 before sending and uses the bounded ASCII
name `r1-g05-{full-sha256}.{allowlisted-extension}` in `X-File-Name`. The local filename is
not transmitted, avoiding both Unicode header failure and unintended local-name disclosure;
the server still recomputes content identity and remains authoritative.

### 5.6 Command review, dependency freshness, and independent recomputation

Every material Event, correction, attachment, Finance, Allocation and Closeout form opens a
browser-native confirm/cancel review before an idempotency key is created or a request is
sent. The review names the canonical target, intended effect, evidence requirement, target
revision and current read-model freshness. Cancel sends no request. Closeout additionally
names the exact cycle, business close date, immutable receipt effect, Financial Spine version
and atomic backend Gate recheck.

Every Finance/closeout action is fail-closed unless the exact V4 `readContractVersion`,
decision object, scope object, authorization decision reference, integrity state and action-specific
`actionContext.*.enabled` value validate together. PARTIAL, stale, unavailable,
permission-unknown, revision/snapshot mismatch, trace-incomplete and closed states disable all
dependent material actions. A successful Finance command sends the exact action
`precondition` as `expectedDecision`; allocation additionally sends only a selected canonical
same-snapshot `candidateRef`, both displayed residuals and a proposed amount no greater than
`maxAllocationRial`. Mutation invalidation makes the view stale until E12 is reread. Backend
scope, capability and atomic current-state recheck remain authoritative. Only canonical result
IDs may survive a successful same-cycle refresh; they are cleared on cycle/scope/role change or
denial.

Before any monetary render, the client independently validates row arithmetic and scope,
deduplicates canonical obligations/Parties/Bank Facts/Inventory movements, and recomputes all
trace-derivable totals (revenue, acquisition/direct cost, profit, unresolved obligation count,
evidence/inventory gaps, Party residual and Bank residual). A mismatch with E12 suppresses the
financial render. `pendingAttachmentCount` and `untracedFinanceCount` remain server-only Gate
inputs because missing records cannot be reconstructed from the trace by definition.

## 6. Explicitly excluded Dashboard components — 28 stable IDs

Exclusion means: not implemented in this bounded candidate, not rendered, not linked, and no
partial placeholder. No excluded component is marked "not applicable"; each is deferred to a
later authorized lane.

| Component ID | Reason for exclusion |
|---|---|
| `PG-TECH-001` | `ROLE-TECH-ASSIGNED` is not enabled by the frozen G05 backend slice (H §16). |
| `TECH-Q-MINE-001` | Requires assigned-work read model `BE-06`; absent from the frozen G05 API. |
| `TECH-D-WORK-001` | A technical Work Order detail endpoint, canonical Work Order identity and assigned-Subject scope are all absent from Backend Seam V4. |
| `TECH-A-EVID-001` | Technical evidence write path is not part of the frozen G05 capability set. |
| `PG-SELF-001` | `ROLE-SELF-SERVICE` is not enabled by the frozen G05 backend slice (H §16). |
| `SELF-Q-MINE-001` | Requires own-item read model `BE-07`; absent from the frozen G05 API. |
| `SELF-D-ITEM-001` | Backend Seam V4 exposes no self-service item detail endpoint, own-item scope decision, or canonical self-service item schema. |
| `SELF-A-RESP-001` | Own-response command endpoint does not exist in the frozen G05 API. |
| `PG-DOS-001` | No vehicle-Dossier read model endpoint exists in the frozen G05 API; only the `vehicle_dossier` projection head is exposed. |
| `DOS-T-CYCLES-001` | Requires a multi-cycle enumeration read model absent from the frozen slice. |
| `PG-YEAR-001` | No business-day Yearbook read model endpoint exists in the frozen G05 API; only the `yearbook` projection head is exposed. |
| `YEAR-T-DAY-001` | Backend Seam V4 exposes projection heads only; it has no business-day Yearbook query, day identity, or day-scoped action contract. |
| `MGT-W-YEAR-001` | Backend Seam V4 exposes no management Yearbook work view, business-day grouping, or year-scoped management action context. |
| `OPS-W-YEAR-001` | Backend Seam V4 exposes no Operations Yearbook work view, business-day grouping, or year-scoped operations action context. |
| `PG-PARTY-001` | No Party-scoped balance page read model exists in the frozen G05 API; Party residual is only a spine trace column. |
| `PARTY-T-BAL-001` | Backend Seam V4 has no Party-scoped balance table query; Party residuals exist only inside one authorized cycle Spine trace. |
| `MGT-C-PARTY-001` | Backend Seam V4 has no management Party card aggregate or Party-scoped authorization decision. |
| `FIN-Q-PARTY-001` | Backend Seam V4 has no Finance Party queue, Party pagination contract, or Party-scoped action context. |
| `MGT-Q-FIN-001` | Cross-cycle management finance queue requires a multi-cycle aggregate read model absent from the frozen slice. |
| `MGT-Q-OPS-001` | Cross-cycle operations queue requires a multi-cycle aggregate read model absent from the frozen slice. |
| `MGT-T-CYCLE-001` | Requires an authorized multi-cycle list; the frozen API is single-cycle scoped. |
| `OPS-T-CYCLE-001` | Requires an authorized multi-cycle list; the frozen API is single-cycle scoped. |
| `OPS-Q-TODAY-001` | Requires a business-day work queue read model (`BE-05`/`BE-13`) absent from the frozen slice. |
| `OPS-Q-BLOCK-001` | Requires an operational blocker read model absent from the frozen slice. |
| `OPS-Q-EVID-001` | Requires an operational evidence backlog read model absent from the frozen slice. |
| `FIN-Q-COST-001` | Cost queue is G-02 inventory-scenario scoped; G-02 is outside the G05 bounded slice. |
| `FIN-Q-EVID-001` | Requires a finance evidence backlog read model absent from the frozen slice. |
| `FIN-T-RECON-001` | PB-01 import/reconciliation read model (`BE-17` ingestion) is not part of the frozen G05 slice; only synthetic PB-01 Bank Facts exist. |

Count check: 9 + 17 in scope = 26; excluded = 28; total = 54.

## 7. Frontend delivery wiring — declared change with no backend effect

`src/worker-v18.js` is the Release-18/19 static-asset entry (`wrangler.release.jsonc`,
`assets.run_worker_first: true`). Because `.html` is deliberately excluded from
`STATIC_EXTENSIONS`, an HTML page is unreachable unless the Worker routes it.

This candidate adds one route branch for the bounded G05 page:

- paths `/r1-g05`, `/r1-g05-v20`, `/r1-g05-v20.html` (with trailing-slash variants);
- **authentication-only**: an unauthenticated request is redirected to `/`;
- **no persona allowlist**: the branch deliberately does not use the existing
  personal-username sets, because UX §0.1 and §16.2 #24 forbid keying a route to a personal
  identity;
- every capability, object-scope, monetary, attachment and closeout decision is made by the
  frozen G05 API in `worker/index.ts` / `src/r1-g05-closeout-spine.js`.

`src/worker-v18.js` changes only the authenticated static-page delivery branch. This branch
changes no G05 API handler, no authorization rule and no data path.

`public/_headers` gains no-store for the G05 HTML shell and a short revalidated cache for the
G05 script/style assets. No existing cache rule is modified.

## 8. Files in this frontend candidate

| Path | Role |
|---|---|
| `docs/r1-g05-frontend-traceability-map.md` | this map |
| `public/r1-g05-v20.html` | bounded G05 shell; RTL Persian; no role-private component shell before server role resolution; no inline script or inline handler |
| `public/r1-g05-view-model.js` | pure DOM-free view model: state machines, non-leakage, money disclosure, deterministic HTML rendering |
| `public/r1-g05-v20.js` | DOM/fetch binding only: requests, retry, cache clearing, integrity verification, event delegation |
| `public/r1-g05-v20.css` | RTL layout, state styling, 44×44 CSS px targets, WCAG 2.2 AA contrast |
| `public/_headers` | cache policy for the new assets |
| `src/worker-v18.js` | authentication-only page delivery branch (§7) |
| `tests/r1-g05-frontend.test.mjs` | focused frontend tests |
| `tools/r1-g05-frontend-evidence.mjs` | fail-closed parser/calculator for raw candidate-bound browser receipts and capture hashes |
| `tools/r1-g05-validation-receipt.mjs` | command/output/exit-code receipt capture for the H evidence package; not a test harness |
| `tools/r1-g05-package-evidence.mjs` | post-commit fail-closed H packager for the binary patch, raw commit, NUL tree, raw receipts/captures and SHA-256 manifest |
| `tools/check-release18-static.mjs` | extends the existing built-client integrity check to the G05 shell/assets and personal-name prohibition |
| `package.json` | extends the repository-native syntax check to the new G05 scripts/tools |
| `CHANGELOG.md` | material change record |

## 9. Frozen blocker closure contract

| Blocker | Frontend V2 closure |
|---|---|
| `G05-FE-CONTENT-001` | Material Finance and closeout affordances consume only validated V4 per-action `enabled` plus exact precondition; every unknown/partial/stale/mismatched state is disabled while complete/fresh/authorized actions remain usable. |
| `G05-FE-CONTENT-002` | PARTIAL or trace-integrity failure suppresses every affected monetary/residual value; the 12-stage Spine invalidates monotonically after the first incomplete canonical stage. |
| `G05-FE-CONTENT-003` | UI displays and validates Backend `asOf`, read-contract/database versions, state revision, snapshot, object/cycle and authorization decision reference. Browser receipt time is transport metadata only. |
| `G05-FE-CONTENT-004` | Allocation uses only a V4 same-snapshot candidate, displays Bank and obligation residuals plus proposed amount, and echoes exact `expectedDecision` and `allocationCandidateRef`. |
| `G05-FE-CONTENT-005` | Projection continuity requires exactly one each of `vehicle_dossier`, `ownership_cycle`, `yearbook`, one event source identity, and `sourceRevision === event.revision`; missing, duplicate, unknown, cross-source and stale revisions fail. |
| `G05-FE-TRACE-001` | The exhaustive 26/28/54 partition is preserved; all 28 exclusions below have standalone reasons, including `SELF-D-ITEM-001`. |
| `G05-FE-EVIDENCE-001` | Evidence outcomes are calculated from raw candidate-bound browser receipts and hashed captures; missing/mismatched runs fail closed and no PASS/viewport/console array is manually authored. |

Acceptance gates `FE-V2-01` through `FE-V2-14` are executable requirements of the focused
suite and evidence tools. This map never claims Browser proof as Backend authorization proof.

## 10. Open blockers

`NONE` in the living implementation contract; every closure remains subject to raw validation
and H review.

Explicitly **not** claimed complete by this candidate: full 54-component Dashboard, G01–G04,
Yearbook/Dossier/Party pages, PB-01 import/reconciliation, human/device UAT, real Cloudflare
D1/R2 execution, Staging, Production, real data, and any push/PR/merge/deploy action.
