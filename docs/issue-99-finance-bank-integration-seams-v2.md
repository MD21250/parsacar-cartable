# Finance Wave 1 bank integration seams — architecture receipt

## Authority and scope

This source-only follow-up is owned by Finance under Issue #99 and depends on the merged Finance Core migration `0034` plus the Bank ingestion contract in Issue #100 / Draft PR #105.

It adds only the persistence and application boundary that `0034` does not contain:

- durable bank import batch identity;
- immutable raw statement metadata and an attachment or opaque storage reference;
- durable row and batch outcomes;
- durable coverage, overlap and gap segments;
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

`applyBankStatementImport` validates the complete command before any write and then submits one D1 atomic batch containing, as applicable:

1. import-level Finance idempotency receipt;
2. immutable import batch metadata/outcome;
3. Bank-Fact-level idempotency receipt;
4. canonical Bank Fact;
5. raw-artifact evidence reference;
6. Finance audit event;
7. durable row outcome;
8. coverage/overlap/gap segments;
9. completed receipt states.

Any constraint or canonical Finance persistence failure aborts the entire D1 batch. The service returns no partial-success state. An exact completed replay returns the existing batch; reuse of the key with a different request fingerprint conflicts deterministically.

## Frozen `bank_statement` requirements

An accepted Bank Fact with `source_type=bank_statement` must have all of the following:

- immutable SHA-256 artifact identity;
- source row key, source row identity and SHA-256 row hash;
- parser name and version;
- one exact current canonical bank account with an explicit matching privacy class;
- direction;
- non-negative integer IRR amount;
- an offset-aware posting instant, never an invented date-only posting time;
- current raw-artifact evidence and a Finance audit event in the same application transaction.

The Bank Fact remains movement truth only. The schema and service add no business purpose, Party, Provider, Vehicle, Ownership Cycle, Obligation, income/expense or P&L inference.

## Artifact and privacy boundary

D1 stores metadata and references only. `attachment_id` points to the existing canonical attachment record when available; otherwise `storage_reference` is an opaque adapter-owned reference. This seam does not create an R2 key convention or store raw file bytes in an invented location.

The application requires an explicit `financial` or `manager_private` mapping that matches the canonical Finance account before any accepted effect. Unresolved/rejected attempts can retain an account fingerprint plus an explicit resolution state, or `unavailable` when deterministic detection never produced an account; they do not receive a fake canonical account. Likewise, a rejection before parser selection keeps parser name/version absent with an explicit outcome reason instead of inventing parser metadata. The service does not infer privacy from statement text, bank description, legal owner or uploader identity.

## Internal-transfer candidate review

Migration `0034` already preserves transfer pairs as candidate/review/confirmed lineage, requires explicit outflow and inflow Bank Facts, keeps fees as a distinct proven `bank_fee` obligation, and prevents a confirmed pair from creating income or expense. Migration `0035` additionally rejects a same-account self-pair.

The following contracts remain deliberately unresolved and are not guessed in this PR:

1. **“Our account” eligibility.** A canonical Product rule has not yet defined whether eligibility follows legal ownership, operational control, an explicit configuration flag, a temporal mandate, or another approved relation. Legal owner alone is insufficient because company-owned, manager-owned and mixed-use accounts all exist.
2. **Mixed-use statement privacy.** The current Finance Core privacy contract is `financial` or `manager_private`; no approved rule determines row-level promotion/declassification inside a mixed-use statement. Until that decision exists, ingestion must use an explicit controlled account/privacy mapping or remain review-required.
3. **Candidate proof retention.** PR #105 requires exact mutual account evidence plus a deterministic link reference before proposing a pair, but `0034` does not persist that matching proof on `finance_internal_transfer_pairs_v2`. Candidates remain proposals. Confirmation must not infer eligibility from descriptions, similar amounts or legal owner, and a later approved contract may add evidence linkage without redefining Bank Facts.

These unresolved decisions belong to Product/Finance authority. They do not authorize Provider, Vehicle, Obligation or P&L classification during bank ingestion.

## Deployment boundary

SOURCE ONLY. No Production migration, deploy, D1/R2 write, seed, backfill or reclassification is authorized or performed by this follow-up.
