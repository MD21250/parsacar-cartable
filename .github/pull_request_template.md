## Summary

Describe what changed and why.

## Baseline

- Base `main` SHA:
- Current Production SHA (if relevant):
- Branch created from latest `main`: [ ]

## Impact

- User impact:
- Database impact:
- Deployment impact:
- RBAC/privacy impact:

## Validation

- [ ] `npm test` passed.
- [ ] Allowed and forbidden direct URL/API role paths were checked when RBAC or scoped data changed.
- [ ] Sensitive financial fields remain absent from non-finance responses when relevant.
- [ ] Database changes are additive, idempotent, retry-safe and non-destructive.
- [ ] Uncertain master-review rows remain untouched unless this PR is explicitly an approved review-resolution task.
- [ ] No password, token, key, cookie, signed URL, personal data, production record, backup, or generated secret is included.
- [ ] One real event still has one canonical domain effect; this change does not create a parallel financial/inventory ledger effect.
- [ ] `CHANGELOG.md` was updated for a material change, or the change does not require an entry.
- [ ] The development safety checklist in `docs/DEVELOPMENT_SAFETY_CHECKLIST_20260814.md` was reviewed.
- [ ] Production deployment is not part of this pull request and requires separate explicit approval.

## Production safety

- [ ] No Production D1/R2 mutation is performed by this PR workflow.
- [ ] If a future Production migration is required, backup + restore proof + preflight + owner approval are explicitly required before it.
