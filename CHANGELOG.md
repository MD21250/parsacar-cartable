# Changelog

## Operations real-pilot candidate

- Replace the Pilot PWA icon set with owner-supplied regular, maskable, and Apple touch PNGs; publish all install resources before authentication; and invalidate the prior manifest/service-worker cache release.
- Replace the Android PWA launcher artwork with the owner-provided Parsacar vehicle-cartable icon at the required 192px and 512px manifest sizes.
- Add a mobile-only PWA installation notice with the native Android install prompt, Safari-specific iPhone guidance, standalone-mode suppression, and complete 192/512 app icons.
- Correct intake media byte validation with one raw binary request per file, exact per-slot progress, distinct metadata/type/size failures, verified R2 staging, lightweight derivative-only previews, concurrent isolated slots, and a compact secondary document follow-up control without a database migration.
- Scope offline intake drafts to the authenticated organization/user, start original media transfer concurrently with bounded preview preparation, add safe staged-file cleanup and atomic near-cap media replacement, correct personal task counts, and project deduplicated follow-up lifecycle events without a database migration.
- Redesign the Pilot intake and current-cycle workspace with a light token-driven tabbed dossier, measured immediate media uploads and derived previews, full-cycle edit/archive guards, one-minute Tehran entry time, distinguishable active inventory, an unscoped action center, and compact business-event timelines without a database migration.
- Separate new-vehicle intake from canonical current-cycle search, add IndexedDB draft recovery and verified upload progress/retry, compact active inventory, a current-cycle dossier media gallery/chooser/edit/archive path, and a centralized charcoal/orange Operations palette without a database migration.
- Refine the mobile intake form with four visually distinct collapsible cards, compact inline document follow-up toggles, nested exterior/interior media accordions, neutral surfaces, restrained checkbox focus, and in-field Iranian plate placeholders.
- Add current-cycle-only vehicle inventory and canonical VIN/segmented-plate/type search to Operations, reuse one shared Iranian plate component, persist extensible plate classifications, require explicit document/belonging receipt states, and create idempotent urgent insurance follow-ups inside the successful intake transaction.
- Require a complete segmented Iranian plate and at least one intake photo or a video of no more than 90 seconds, keep VIN optional with an ordinary Operations follow-up, add controlled vehicle type/year/color inputs, conditional document metadata, the revised belongings checklist, intake notes, and real microphone audio without treating audio as visual intake evidence.
- Add a Pilot-only Operations intake and quick-report upgrade: active-file auto-selection without user-facing cycle controls, optional entry time, Tehran-safe Jalali dates, received-document and vehicle-belonging capture, private multi-media R2 persistence, MediaRecorder audio, later organization-scoped linking, active-vehicle API filtering, idempotent writes, and additive D1 storage without Production resource changes.
- Make forced password change complete navigation into Operations and publish the Pilot-only install manifest as «ثبت سریع» with the daily-report landing page.
- Add an isolated, role-named Operations runtime profile for permanent `pilot-real` and disposable `pilot-uat` resources, with a default-deny API/page boundary that excludes Finance, banking, Sepidar, user administration and settings.
- Add a Persian mobile-first Operations experience with Jalali input/display adapters, Tehran time presentation, durable vehicle/cycle context, audited evidence replacement/soft deletion and idempotent operational writes.
- Add versioned, additive pilot schema and authorization migrations, forced first-login password change, bounded account activation/cleanup, isolated browser UAT, D1 integrity checks and a fixed-resource data-protection/rollback contract.

## P0 operational vehicle capture

- Reject part installation dates before the preserved receipt in both the Worker and form, keep failed form values visible, and persist valid lot/cycle installation movements with clear source lineage.
- Preserve and expose the submitted physical inventory source reference in the Operations G02 read model, and render signed stock effects without raw undefined values.
- Preserve the server-authorized vehicle and active-cycle context between the main workspace and Operations, unlock cycle-scoped parts navigation, and make provider details close safely on compact mobile viewports by close action, Escape, backdrop or browser Back.
- Added a scoped provider-work detail and lifecycle surface so Operations can start and complete the preserved job, record a mandatory completion report and optional evidence, while keeping the Finance-set amount read-only and creating no financial transaction.
- Connected the scoped P0 vehicle/cycle and open provider-work commitment to Finance, added a capability-gated declared-amount review that creates no bank/payment/settlement fact, preserves context across navigation, and projects the resolved state back to Operations and the timeline.
- Added a dossier-level Operations action for persisted external provider work with referral scheduling, optional reported amount, open-amount handling, scoped authorization, immediate dossier refresh and timeline projection.
- Allow a returned task with persisted evidence to be resubmitted without another upload, preserve the existing evidence, and show the Operations correction note to the assigned technician.
- Make pending-review task cards open the existing Operations review surface, with optional acceptance notes and mandatory return notes enforced by the Worker.
- Prevent the task assignment form from dereferencing React's cleared submit target after the work order has already persisted.
- Serve the canonical Operations action center through the real P0 app-router page on isolated Staging instead of rewriting it to a missing static asset.
- Added one authenticated, role-based vehicle flow for canonical intake, cycle selection, work assignment, technical result capture, operational review, provider work and the vehicle workspace.
- Added scoped, hashed R2 evidence with durable D1 metadata, idempotent commands, audit events and default-deny object authorization.
- Added an additive provider-work model where unknown amounts remain null, stay visible for financial review, do not enter profit calculations and block closeout until separately resolved.

## R1 Production cutover remediation candidate

- Route the canonical G01-G05 Worker modules through worker/index.ts while preserving the complete legacy fetch and scheduled-handler fallback.
- Add an additive, conflict-safe role/capability bootstrap and a preview-first membership activation tool; no user membership is activated by migration.
- Add a server-authorized Persian RTL role workspace with scoped vehicle and ownership-cycle selectors and least-privilege navigation.
- Make `/operations-v18` the canonical Operations landing, retain person-named URLs only as redirects, and remove internal release terminology from rendered workspace copy.
- Add a read-only empty-ledger authorization preflight, a separately confirmed transaction-bound data-only bootstrap, and an active-subject membership preview that refuses unmapped apply.
- Isolate person-named route aliases in a legacy compatibility module and replace the stale numbered login footer with the Persian product label.

All material changes to Parsacar Cartable are recorded here.

## [Unreleased]

### Added

- Add the complete R1 G04 internal bank-transfer slice: one immutable transfer identity, an atomic PB-01 debit/PB-02 credit Bank Fact pair, retry-safe commands, append-only correction/reversal lineage, zero vehicle-cost/revenue/profit-and-loss effect, backend organization/role/capability/account authorization, reconciliation, and a Persian RTL Finance/Management UI.
- Add the complete R1 G03 third-party payer and non-destructive financial-reversal slice: explicit buyer/payer/recipient identities, immutable original/reversal/valid Bank Fact trace, same-cycle exact allocation and residual reconciliation, canonical account/profit derivation, and a Persian RTL capability-driven Finance/Management UI.
- Add the complete R1 G02/GV-02 inventory-return slice: Operations-owned receipt/install/return capabilities, immutable receipt-lot provenance, Finance-owned valuation and PB-01 settlement through the canonical Financial Spine, exact parent-install cost restoration, and a Persian RTL capability-driven UI without recreating purchase expense.
- Add the local-only R1 G01/GV-01 vertical slice: one VIN-stable Vehicle Asset, idempotent initial acquisition and post-close reacquisition, two sequential lifetime-dossier rows, explicit per-cycle Bank Fact and sale identities, independent G05 Financial Spine drill-downs, and Persian RTL Management/Finance/Operations UI coverage.
- Add the bounded local-only Persian RTL R1 G05 Frontend V2 for Management, Finance, and Operations against Backend Seam V4 `28dcbe20`: authoritative decision metadata, fail-closed Finance actions, monotonic financial disclosure, same-snapshot allocation, exact projection continuity, and candidate-bound browser evidence.
- Add the local-only R1 G05 backend closeout spine: membership/role/capability/object-scope authorization, canonical event revisions and projections, recoverable content-hashed D1/R2 attachment linkage, Finance Core V2 obligation/bank/allocation APIs, Party and inventory-aware vehicle-profit evidence trace, and an atomically guarded immutable idempotent closeout receipt.
- Add the Issue #99 Finance Core V2 persistence foundation for explicit obligations/claims, financial accounts, bank facts, many-to-many allocations, residuals, open commitments, internal transfers, cycle attribution, idempotency/revision receipts, non-destructive audit, and Manager-Private storage isolation without legacy backfill or runtime cutover.

### Fixed

- Restore a mobile-first canonical vehicle-intake dialog on the Operations workspace, bind `#intake` and the internal assistant to `/operations-v18#intake`, and submit VIN/temporal-plate/ownership-cycle data through `POST /api/vehicle-assets` without adding a parallel legacy write path.
- Include existing canonical vehicle identities and ownership cycles in the authorized workspace selector when no G01 dossier entry exists yet, while preserving scope isolation and keeping VIN-dependent G01 actions fail-closed.
- Correct the local-only R1 G05 Backend/API seam with one server-derived Financial Spine decision envelope, separate read-integrity and business-readiness states, canonical obligation/PB-01/allocation action contexts, same-snapshot dual residuals, stale-snapshot invalidation, and batch-time state/authorization preconditions without changing schema or accounting rules.
- Separate canonical Event recorder, performer, task assignee, business date and recorded time; reject alternate-key duplicate G05 economic sources at the database boundary; bind synthetic PB-01 Bank Facts to server-owned account provenance; and keep Finance read-only for Event creation/correction.
- Preserve the authoritative gross bank movement while exposing allocated, unallocated and inconsistent amounts separately; any residual now remains review-required and blocks the “ready for Sepidar control” state until the full bank amount is accounted for.
- Add a synthetic regression fixture for an economic payment with a small residual, without modifying any historical bank or master-review row.

### Changed

- Retired the completed, version-specific v20.1 release and finalizer workflows after preserving their immutable run and artifact receipts; reusable CI, backup/DR, health and protected Production workflows remain.
- Added a canonical Production baseline and an accounting-workbook delta audit documenting exact artifact hashes, v11/v12 differences and the frozen-import boundary.

### Security

- Enforce G04 Finance mutation and Management read/reconciliation access with current organization, membership, capability, and per-account debit/credit scopes; recheck authorization inside every atomic batch, block orphan or allocated internal-transfer facts, and return uniform non-leaking unavailable responses.
- Enforce G03 Finance write and Management read-only access at the current membership/capability/object-scope boundary, recheck authorization and G03 state inside every atomic D1 batch, reject cross-cycle or duplicate effects, preserve reversal reason/actor/time, and return uniform unavailable responses to Operations, technical and self-service roles.
- Enforce dedicated G02 physical capabilities at the current organization/membership/role/object-scope boundary without mapping them to G05, keep Operations responses amount-free, reject cross-cycle leakage, negative stock and over-return in D1, verify canonical R2 valuation evidence, preserve append-only movement/evidence/audit lineage, and block ordinary inventory changes after closeout.
- Enforce G01 cycle terminality and source-link immutability in D1, reject cross-cycle Bank Fact allocations, scope PB-01 decision facts to the exact registered cycle, and keep lifetime dossier reads amount-free so Operations receives no finance payload.
- Bind every material G05 Finance/closeout action to its Backend V4 decision precondition, clear protected state on uniform denial, suppress partial monetary/residual disclosure, and keep the Operations surface free of financial text and protected finance identifiers.
- Bind R1 G05 material Finance commands to opaque server-returned decision/action references; suppress amounts and actions on partial reads; and preserve uniform unavailable responses when membership, capability, object scope, or attachment authority is absent or revoked.
- Enforce R1 G05 finance and server-derived attachment authorization in the Worker/API, revalidate current R2 bytes before evidence use, block ordinary post-close mutations, and return a uniform unavailable response to technical/self-service roles so protected amounts, identifiers, metadata, bytes, counts, and existence are not disclosed.
- Hardened the recurring Production D1 backup workflow so Wrangler export output is captured on the runner and URL-shaped values are redacted before any failure log is emitted.
- Kept all 2,318 uncertain master-review rows outside repository maintenance: no automatic resolution, merge, deletion, re-import or canonicalization.

## [20.1.0] - 2026-08-14

### Added

- Added recurring read-only Production D1 health evidence and a daily private D1/R2 backup with isolated restore and checksum validation.
- Added a persistent five-vehicle Worker/API integration test covering canonical forms, inventory, bank confirmation, reconciliation and role-gated dossiers.
- Added a manager-only canonical sold-vehicle closure/archive gate with immutable `vehicle_closures` evidence.
- Added a read-only machine UAT preflight for live release/security headers, unauthenticated role boundaries, D1 integrity and non-sensitive readiness of the nine expected active accounts.

### Fixed

- Optional form money fields now bind as explicit `null` rather than `undefined`, preventing D1 binding failures when optional commission/deposit/amount fields are omitted.
- Final vehicle closure can no longer bypass confirmed bank collection, customer handover, legal/deal obligations or plate-transfer resolution through the legacy sales-status route.

### Operations

- Production migration `0027_vehicle_closure_archive.sql` was applied after a fresh full D1/referenced-R2 backup, isolated restore, SHA-256 round-trip and preflight integrity checks.
- Production Worker `20.1.0` was deployed from source commit `a3b155094229211bf671dd28717e02d87b358706`; Cloudflare Worker Version ID is `9be0395e-8a90-4b69-a3b4-c6d7ddbca96e`.
- Final read-only release verification passed in run `31791200616`; release receipt artifact ID `9215535218` has digest `sha256:8fbfa69473cbe9c324c6b895cf2292d7df9de608672aaf8b6aada97f8432e362`.
- Machine UAT preflight passed in run `31793302283` without Production business-data mutation; artifact ID `9216357733` has digest `sha256:a9af305c5f8e8527618484ba60dc073b6a0f3041ac71873e419f88413d9fc0dd`.
- RPO target is 24 hours and RTO target is 4 hours; the RTO remains a target until a timed disposable-environment recovery rehearsal is evidenced.

### Changed

- Updated repository handoff/release documentation from the old 20.0.0 baseline to the verified 20.1.0 Production evidence while keeping the deployed Worker source SHA distinct from later `main` governance/documentation commits.
- Added explicit repository ownership and a private vulnerability-reporting policy.

### Security

- Added weekly Dependabot version-update checks for npm dependencies.
- Added a read-only GitHub Actions audit that rejects high or critical vulnerabilities in Production dependencies without running package lifecycle scripts.
- Machine UAT evidence deliberately excludes password hashes, credentials, session tokens and secrets.

## [20.0.0] - 2026-08-12

### Added

- Added a fully isolated five-vehicle lifecycle archive with synthetic people, bank, warehouse, documents, costs, inventory movements, employee performance, closed cases, bank reconciliation, and per-vehicle profit/loss evidence.
- Added complete master-row dispositions, supplier and party registry, exact bank/card/IBAN directory, voice booklet and lexicon, and relationship edges so uncertain rows stay searchable and can be linked through the review center without changing live stock or finance.
- Added an exact-match bank print page that resolves missing owner names from the master identifier directory, exposes conflicts instead of guessing, and prints confirmed transactions with cost/invoice allocations.
- Added a strict all-curated-sheet import gate and a package verifier; the old 4,708-row package is rejected because it covers only 30 of 66 curated sheets.

### Fixed

- Extended master projection across vehicle, operations, documents, inventory, bank, settlement, supplier, party, and later chat sheets, including the complete vehicle 31666 person/part history sample.
- Enriched all six voice-to-form draft types from the master lexicon while keeping every result confirmation-only.

### Fixed

- Made structured parts forms update the live balance atomically, reject negative stock, and preserve before/delta/after audit evidence.
- Made vehicle entry, exit, contractor handover, customer delivery, and return forms update the current vehicle location, responsible person, follow-up state, and movement history together.
- Prevented a spoken, handwritten, or manual financial note from being marked as bank-confirmed without bank-statement provenance and sufficient evidence; exact bank rows now receive duplicate fingerprints.
- Required vehicle contracts to connect to an explicit stable vehicle record so purchase, sale, direct cost, and provisional profit cannot become orphan records.
- Added guarded partial/full allocation from a confirmed bank row to supplier invoices and vehicle purchase/sale records, with over-allocation prevention and non-destructive cancellation.
- Added multi-line supplier invoices with subtotal, VAT, discount, allocation scope, and server-side total verification.
- Upgraded production dependencies so the runtime dependency audit reports zero known vulnerabilities.

### Added

- Structured yearbook context for working/closed days, event kind, performer, outside party and role, handover parties, invoice reference, cost/payment state, and return state.
- Operational-integrity migration 0025 with vehicle identity, immutable inventory balance evidence, movement context, supplier-invoice amount/reconciliation controls, financial reconciliation links, bank fingerprints, and a provisional vehicle-profit view that excludes cash movements from profit.
- Voice-to-form draft classification for all six Parsacar forms. A multi-event Persian transcript becomes a confirmation queue and never writes a form until the user reviews and submits each draft.
- Regression scenarios for negative stock, vehicle-state synchronization, false bank confirmation, and six-way Persian voice classification.

### Fixed

- Synchronized the Worker release header with the package version so health checks, diagnostics, and deployed assets report one release.
- Added explicit accessible names to finance and forms list filters found during the live production audit.

- Closed the Forms Center permission bypass: Alireza retains operational forms, Amir retains daily reporting plus vehicle entry/handover, and other employees can create only their daily report.
- Raised manager-dashboard microcopy, badge, navigation, task-control, and dialog text to readable minimum sizes on desktop and mobile.

- Fixed the forms center bootstrap crash caused by an out-of-scope finance-inquiry reference.

### Added

- A categorized master-data review center with conflict-safe vehicle/person/part linking, assignment, duplicate handling, evidence confirmation, rejection/reopening, optimistic concurrency, immutable source hashes, and an auditable decision history. Financial evidence confirmation explicitly does not create a canonical bank transaction.

- A reviewed relationship graph for master data: exact full-plate vehicle matching/creation, source-backed historical vehicle events, explicit performer links, historical part consumption, manager performance evidence, vehicle dossier history, and operations inventory history without changing live stock balances or treating uncertain finance as canonical.

- A manager-only, resumable master-data import console that verifies the approved XLSX and JSONL hashes in the browser and Worker, stores the source workbook in private R2, imports rows idempotently in bounded D1 batches, and finalizes only after exact row/hash counts succeed.

- A single-source domain event core for all six Forms Center workflows: daily events and follow-up tasks, inventory movements, unverified financial claims, supplier invoices and lines, vehicle deals and obligations, and vehicle movement document/equipment snapshots.
- Idempotent source submission identifiers and source-to-domain routing prevent a retry or a second module from creating the same operational event twice; existing generic form records are preserved in a controlled review queue.

- An evidence-based employee performance panel for managers, derived from task completion, due dates, manager review outcomes, rework, and the employee's own daily reports. Provisional scores require a minimum sample and are explicitly not a payroll or disciplinary ranking.

- An owner-approved, one-time Release 0020 operation that validates `main`, stores and verifies a complete D1 backup in the private Parsacar R2 bucket, applies only the additive finance-inquiry migration, verifies schema and foreign keys, then deploys and smoke-tests the Worker.
- An isolated financial inquiry case system for Zahra and finance managers: questions can be recorded without an existing vehicle or transaction, optionally carry manual clues and protected evidence, be addressed to Pejman and/or Mobin, continue as an audited conversation, and generate notifications without creating accounting records.
- A comprehensive tabbed vehicle case view with lifecycle stages, intake, documents, movements, work, role-gated finance, files, and audit history.
- A dedicated orange Parsacar browser/PWA icon replacing the generic blue application mark.
- Responsive per-vehicle dossier cards with identity, status, location, responsible person, next action, tasks, movements, documents, insurance, intake data, attachments, and role-gated finance details.
- A narrowly scoped vehicle registration and initial-entry workflow for Amir, including condition, location, odometer, equipment, documents, and photos without financial access.
- A finance vehicle dossier for Zahra and finance managers with vehicle operations, movements, documents, invoices, payments, balances, deals, and recorded costs.
- A shared Jalali date-input layer that keeps ISO values for APIs while presenting and accepting Persian calendar dates throughout the interface.
- Automated mobile, dossier, role-access, and upload-ownership regression coverage.
- Manual GitHub Actions Production deployment workflow protected by the `production` environment, mandatory confirmation, repeat validation, Wrangler dry-run, and smoke test.
- Production deployment guide that keeps D1 migrations separate from Worker deployment and requires backup/preflight before schema changes.
- Repository-level Codex and contributor rules in `AGENTS.md`.
- GitHub Actions validation for pull requests and `main`.
- A safe `.env.example` containing only non-secret local tool defaults.
- A pull request checklist for security, D1 safety, tests, and deployment impact.

### Changed

- Aligned the shared interface palette with parsacar.ir: deep navy `#003d59`, orange accent `#fe6625`, white surfaces, and dark neutral text.

- The Forms Center now starts a real domain process and displays its canonical status instead of acting as an independent parallel ledger. Manager financial notes remain claims requiring reconciliation and never become confirmed bank transactions automatically.
- Dashboard typography is larger and the visual system now uses a warm workspace background, stronger surface boundaries, denser information hierarchy, and controlled orange accents inspired by the preferred earlier design.
- Vehicle dossier navigation uses a wrapped mobile grid rather than horizontal scrolling.
- Mobile navigation, tabs, dialogs, dashboards, task forms, finance pages, and action grids now reflow without horizontal page scrolling or clipped controls.
- Vehicle and task lists now emphasize independent records and the signed-in employee's own responsibilities while retaining manager-wide oversight.
- Repository ignore rules now exclude Cloudflare deployment tools, D1 backups, Codex logs, and other generated runtime state.

### Security

- Financial inquiry records, threads, and R2 evidence are access-controlled independently from the accounting ledger; opening them never creates or edits a vehicle or financial transaction.
- Vehicle dossier finance data is returned only to finance-authorized roles and sensitive dossier access is audit-logged.
- Amir's media upload permission is limited to intake photos for vehicles currently assigned to him.

## [19.1.1] - 2026-08-09

### Fixed

- Forms now reject non-existent vehicle IDs for every role before saving a record.
- Persian-digit and grouped-number entry works consistently in structured form amount, quantity, and odometer fields.
- A failed attachment upload no longer presents a saved form as a failed submission, preventing accidental duplicate form records.
- Repaired the structured business forms migration and internal forms-center failure.
- Removed the large empty management-dashboard gap with independent responsive columns.
- Added safe one-time VAPID configuration for device notifications.

### Security

- Removed generated server artifacts containing build-time secrets from source control.
- Removed seeded password hashes, salts, and personal email addresses from the authentication migration.
- Kept account activation interactive so plaintext credentials are never stored in the repository.

[Unreleased]: https://github.com/MD21250/parsacar-cartable/compare/a3b155094229211bf671dd28717e02d87b358706...HEAD
[20.1.0]: https://github.com/MD21250/parsacar-cartable/commit/a3b155094229211bf671dd28717e02d87b358706
[20.0.0]: https://github.com/MD21250/parsacar-cartable/commit/470bec418a0017395a59e46f5a378768261890f5
[19.1.1]: https://github.com/MD21250/parsacar-cartable/releases/tag/v19.1.1
