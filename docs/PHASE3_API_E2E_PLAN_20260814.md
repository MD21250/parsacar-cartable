# Phase 3 Persistent API E2E Plan

This plan exercises five disposable vehicles against the real Worker routing and a persistent disposable SQLite/D1-compatible test database. It must not use Production data or make Production requests.

Acceptance: create five vehicles, route canonical forms, preserve idempotency, enforce RBAC, confirm synthetic bank rows through the finance API, reconcile purchase/invoice/sale, verify vehicle dossier state, and finish with zero foreign-key violations.

Known gap: the current live-path application reaches customer handover but does not expose a verified canonical vehicle-close/archive transition. Project requirements state that closing is allowed only after collection, plate transfer, debts, and obligations have been determined; the sold file must remain in active archive rather than be deleted.
