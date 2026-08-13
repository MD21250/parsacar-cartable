# Security Policy

## Supported version

Only the current `20.x` Production line receives security fixes.

## Reporting a vulnerability

Do not open a public Issue containing a suspected vulnerability, credential, personal record, financial record, production URL with authentication material, database export, or log containing sensitive data.

Report the problem privately to the repository owner through the agreed private channel. Include only the minimum reproduction details needed to confirm the issue and redact all real Parsacar data.

## Response rules

- Revoke or rotate exposed credentials outside GitHub before discussing a code fix.
- Preserve evidence without committing secrets, logs, backups, or real records.
- Fixes must use a short-lived Branch and Pull Request and must pass `npm test`.
- Authentication, RBAC, finance, upload, D1, and R2 fixes require regression coverage for both allowed and forbidden paths.
- Production database changes remain additive and require a verified Backup plus explicit owner approval.
