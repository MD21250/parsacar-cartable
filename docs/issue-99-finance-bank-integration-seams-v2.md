# Finance Wave 1 bank integration seams — architecture receipt

## Authority and scope

This source-only follow-up is owned by Finance under Issue #99 and depends on the merged Finance Core migration `0034` plus the frozen Bank ingestion contract in Issue #100 / Draft PR #105 at `dbc7bd010c6057a0143f101d23c6743fa55edc08`.

It adds only the persistence and application boundary that `0034` does not contain:

- durable bank import batch identity;
- immutable raw statement metadata and an attachment or opaque storage reference;
- orthogonal durable row effect dispositions and review states;
- durable one-to-many import/row review items and explicit `not_processed` rows;
- immutable pending-to-completed count and ordinal reconciliation;
- durable coverage, overlap and gap segments;
- a deterministic #105 `rowResults` to #107 adapter with exact source dispositions, Bank Fact mappings, ordered review payloads and duplicate proof;
- Finance-owned reads for current account mappings, complete Bank Fact lineage and prior durable coverage;
- one Finance-owned atomic application service for canonical accepted rows.

It does not add a parser, UI, Worker route, Provider settlement, Inventory movement, Production import, seed, backfill or runtime cutover. Raw statement bytes are never stored in D1 by this seam.

## 0034 audit decision

Migration `0034` already owns canonical movement truth through `finance_bank_facts_v2`, `finance_bank_fact_evidence_v2`, idempotency receipts, Finance audit events and internal-transfer pairs. Those tables remain authoritative and are not duplicated.

The audit found that `0034` cannot durably answer these import questions:

- which immutable raw artifact and parser produced an import attempt;
- whether an attempt was accepted, rejected, ambiguous, review-required, empty, duplicate or overlapping;
- which source rows were accepted or withheld and why;
- which account/date intervals are covered, overlapping or missing;
- whether the import disposition and every accepted canonical Finance effect committed together.

That gap justifies one additive Finance-owned `0035`.

## Transaction boundary

`applyBankStatementImport` authenticates through the trusted Security boundary, checks `finance.bank_statement.import`, resolves the canonical Finance account through #105, checks the exact account/lineage privacy boundary (and `manager_private.mutate` for private or unresolved imports), reloads the complete Finance-owned Bank lineage, and performs the authoritative #105 pass. It then validates the complete adapted command before any write and submits one D1 atomic batch containing, as applicable:

1. import-level Finance idempotency receipt;
2. pending immutable import envelope with a server-normalized batch fingerprint;
3. Bank-Fact-level idempotency receipt;
4. canonical Bank Fact;
5. raw-artifact evidence reference;
6. Finance audit event;
7. durable source and Finance effect dispositions, exact Bank Fact mapping or separate matched/effective duplicate proof, and independent review state;
8. zero-to-many ordered durable review items per row plus import-scope items, each retaining its normalized payload and fingerprint;
9. coverage/overlap/gap segments;
10. database-verified counts, contiguous `0..N-1` row ordinals and batch finalization;
11. immutable completed receipt states.

Any constraint or canonical Finance persistence failure aborts the entire D1 batch. The service returns no partial-success state. Before the first write it computes the exact D1 statement count and rejects commands above the trusted runtime limit. Lineage insert/duplicate guards and a prior-coverage count/watermark recheck run inside that batch. An exact completed replay returns the existing batch; reuse of the key with different normalized content conflicts deterministically.

The canonical request fingerprint is computed server-side from normalized source content after immutable artifact hashing. Caller `requestFingerprint` is diagnostic only and does not participate in idempotency. The physical idempotency key is a subject-scoped, length-framed SHA-256 of the Security Auth Subject, command type and logical key. Caller actor/privacy/account mappings and caller `existingFacts` are rejected. No Worker/API route is enabled by this PR; a runtime Security SDR v1.2 adapter remains required.

## Frozen `bank_statement` requirements

An accepted Bank Fact with `source_type=bank_statement` must have all of the following:

- immutable SHA-256 artifact identity;
- source row key, source row identity and SHA-256 row hash;
- parser name and version;
- one exact current canonical bank account with an explicit matching privacy class;
- direction;
- positive integer IRR amount;
- an offset-aware posting instant, never an invented date-only posting time;
- current raw-artifact evidence and a Finance audit event in the same application transaction.

The Bank Fact remains movement truth only. The schema and service add no business purpose, Party, Provider, Vehicle, Ownership Cycle, Obligation, income/expense or P&L inference.

## Artifact and privacy boundary

D1 stores metadata and references only. `attachment_id` points to the existing canonical attachment record when available; otherwise `storage_reference` is an opaque adapter-owned reference. This seam does not create an R2 key convention or store raw file bytes in an invented location.

The application requires an explicit `financial` or `manager_private` mapping that matches the canonical Finance account before any accepted effect. Unresolved/rejected attempts can retain an account fingerprint plus an explicit resolution state, or `unavailable` when deterministic detection never produced an account; they do not receive a fake canonical account. A pre-parser rejection may also keep parser name/version, statement period and declared row count absent instead of inventing them. The service does not infer privacy from statement text, bank description, legal owner or uploader identity.

## Row and finalization contract

Every #105 source row has exactly one ordered durable row receipt. `source_effect_disposition` preserves the frozen #105 value; Finance `effect_disposition` is limited to `accepted`, `duplicate` or `not_processed`; `review_state` is independently `not_required` or `required`. This preserves accepted/duplicate effects that also need review and prevents a review item from erasing the Finance effect. Reviews never create extra physical import rows.

Duplicate proof persists `matched_bank_fact_id` and nullable `effective_bank_fact_id` independently plus the full normalized proof payload. Historical replay therefore preserves `matched=A, effective=C`, while terminal reversed lineage legitimately preserves `matched=A, effective=NULL`; neither meaning is collapsed into `existingBankFactId`.

Review reasons are first-class rows in `finance_bank_import_review_items_v2`, ordered independently and linked to either the import or one durable source row. Finalization verifies that every `required` row has at least one item, every `not_required` row has none, stored counts equal physical rows/items, declared count matches when known, and source ordinals are exactly contiguous from zero. Completed batches and their completed bank-import receipts cannot be updated or extended.

`finance_bank_import_batch_reconciliation_v2` exposes stored and actual counts. `finance_bank_statement_application_gaps_v2` reports incomplete batches, count/ordinal/review/receipt/coverage drift, missing import rows and any legacy non-positive statement fact that predates the new insertion guard.

## Internal-transfer candidate review

Migration `0034` already preserves transfer pairs as candidate/review/confirmed lineage, requires explicit outflow and inflow Bank Facts, keeps fees as a distinct proven `bank_fee` obligation, and prevents a confirmed pair from creating income or expense. Migration `0035` additionally rejects a same-account self-pair. The Bank import application returns candidate handoff metadata only; it does not generate or persist transfer pairs in the atomic Bank movement transaction. Candidate persistence remains a separate idempotent application-service concern.

The following contracts remain deliberately unresolved and are not guessed in this PR:

1. **“Our account” eligibility.** A canonical Product rule has not yet defined whether eligibility follows legal ownership, operational control, an explicit configuration flag, a temporal mandate, or another approved relation. Legal owner alone is insufficient because company-owned, manager-owned and mixed-use accounts all exist.
2. **Mixed-use statement privacy.** The current Finance Core privacy contract is `financial` or `manager_private`; no approved rule determines row-level promotion/declassification inside a mixed-use statement. Until that decision exists, ingestion must use an explicit controlled account/privacy mapping or remain review-required.
3. **Candidate proof retention.** PR #105 requires exact mutual account evidence plus a deterministic link reference before proposing a pair, but `0034` does not persist that matching proof on `finance_internal_transfer_pairs_v2`. Candidates remain proposals. Confirmation must not infer eligibility from descriptions, similar amounts or legal owner, and a later approved contract may add evidence linkage without redefining Bank Facts.
4. **Runtime composition.** The source artifact resolver, Security SDR v1.2 implementation, frozen #105 function binding and Worker/API route are intentionally injected boundaries and are not implemented by Finance. The resolver receives metadata/hash only and must return a canonical attachment or opaque storage reference; this PR invents no R2 key/write semantics.
5. **Transfer candidate persistence.** Candidate generation/persistence remains separate from committed Bank movement truth and requires its own idempotent service. A failure there must not roll back an already committed import.

Golden integration fixtures `BANK-001` through `BANK-010` cover correction lineage replay, ambiguous leaves, accepted-plus-review, overlap, pre-parser rejection, `not_processed`, prior coverage gaps, exact replay, normalized-content conflict and fail-before-write oversize rejection.

These unresolved decisions belong to Product/Finance authority. They do not authorize Provider, Vehicle, Obligation or P&L classification during bank ingestion.

## Deployment boundary

SOURCE ONLY. No Production migration, deploy, D1/R2 write, seed, backfill or reclassification is authorized or performed by this follow-up.
