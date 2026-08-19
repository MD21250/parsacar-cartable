# Issue #101 — Provider → Finance General Allocation Adapter

## Bounded scope

This slice implements only the Provider-local application adapter for allocating existing canonical Finance 0034 Bank Facts to existing canonical Finance obligations in the `general_finance` boundary.

Implemented operations:

- `getCurrentBankFactResidualProjection`
- `getObligationBalanceProjection`
- `submitProviderAllocationIntent`

No Provider claim creates an obligation here. No Open Commitment, correction, evidence persistence, Inventory cost link, Manager-Private execution, raw Bank artifact, non-bank settlement, advance model, customer collection, UI, Worker route, migration, schema change, or Production action is included.

## Security boundary consumed

The adapter consumes a trusted Security-owned port with two operations:

- `authorizeGeneralFinanceRead(request)`
- `authorizeGeneralProviderAllocation(request)`

The allocation authorization result must attest both independent decisions:

- `providerCommandAuthority=granted` — the authenticated subject owns the Provider-domain command capability;
- `financeAllocationAuthority=granted` — the canonical Finance allocation authority path permits an effective allocation.

It also supplies the canonical Auth Subject, canonical audit actor and Security/Finance-owned idempotency material:

- `canonicalSubjectId`
- `canonicalAuditActorSubjectId`
- `idempotency.physicalScopedIdempotencyKey`
- `idempotency.requestFingerprint`

These values are obtained from the injected trusted boundary. The Provider payload cannot provide or override them. This module does not define capability names, create physical keys, implement HMAC, derive Auth Subject from `auth_sessions.person_id`, or treat Provider approval as arbitrary Finance write authority.

The runtime adapter implementing this port remains owned by Security SDR v1.2 FINAL and is an external dependency. No Security source file is modified here.

## Finance 0034 boundary consumed

Read authority comes only from the General views:

- `finance_bank_fact_residuals_general_v2`
- `finance_obligation_balances_general_v2`

Scope validation additionally reads:

- `finance_obligation_parties_v2`
- `finance_obligation_cycles_v2`
- `vehicle_ownership_cycles`

Atomic mutation uses the existing 0034 tables:

- `finance_idempotency_receipts_v2`
- `finance_allocations_v2`
- `finance_audit_events_v2`

The injected Finance atomic port is:

- `readOne(sql, parameters)`
- `readAll(sql, parameters)`
- `transaction(work)`

`transaction(work)` must provide a transaction-scoped client with `readOne`, `readAll`, and `run`. It must keep receipt lookup/create, authoritative residual and obligation rereads, every allocation, every audit event, postcondition reads and receipt completion in one atomic transaction.

The present repository has no canonical Worker/D1 transaction runner with this exact guarantee. Connecting the port to runtime is therefore a Finance-owned dependency and is deliberately not approximated with non-atomic D1 calls in this PR.

## Invariants

- Only active General Finance outflow `posting` Bank Facts are accepted.
- Only existing effective payable obligations are accepted.
- Provider Party must be recorded explicitly as `provider`, `creditor`, and `current_account_party` on each target obligation.
- Each obligation must be linked to the exact service-order ownership cycle and vehicle asset.
- Bank Fact revision and current unallocated residual are reread inside the atomic transaction.
- Obligation revision and current outstanding residual are reread inside the same transaction.
- One session may connect one Bank Fact to many obligations; sequential sessions may connect many Bank Facts to one obligation.
- One failing allocation rolls back the whole session.
- An empty allocation proposal creates no receipt, audit event, settlement truth, or allocation.
- Caller-provided Finance residual context is never authoritative.
- Allocation money must already be positive integer IRR/RIAL. Toman and floating-point inputs are rejected at this adapter boundary.
- `paid` and `outstanding` remain Finance projections derived from effective allocations.
- General queries never inspect restricted/core views to decide whether a missing ID is Manager-Private. Missing and private identifiers produce the same non-disclosing result.
- Offset, credit, advance, barter and every non-bank source remain unsupported. No Bank Fact is fabricated.

## Retry and identity

Provider logical settlement/allocation identities remain those frozen at Provider PR #103. Physical subject scoping and the request fingerprint come from Security/Finance idempotency authority and are stored unchanged in the existing 0034 receipt.

On replay, the repository verifies the trusted fingerprint and the exact allocation identities already linked to the receipt. It returns the existing allocation identities plus current Finance projections. It never inserts a duplicate allocation.

No physical-key/HMAC formula is defined or frozen by this module.

## Production safety

- No migration
- No DB schema change
- No seed or backfill
- No D1/R2 write outside synthetic local tests
- No Worker route
- No deploy or Production action
