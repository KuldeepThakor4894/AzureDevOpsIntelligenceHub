# Changelog

## [2.0.0] - 2026-12-10
### Security (Phase 1)
- Eliminated persistent `localStorage` PAT storage (`ado_pat` / `ado_saved`); introduced closure-backed `AzdoSecurity.AuthManager` with idle timeout and request cancellation.
- Added Microsoft Entra ID Bearer & Extension SDK token support plus PKCE helper (`buildEntraPkceAuthRequest`).
- Fixed XSS vectors (`escapeHtml`, `sanitizeUrl`), CWE-1236 CSV/Excel formula injection, telemetry redaction, cross-project group leakage, and removed hardcoded developer identity fallbacks.

### Data Accuracy & Module Upgrades (Phases 2 & 3)
- Separated CI builds (`build_only`) from real classic Release & YAML Environment deployments (`deployed`) and removed branch-name environment heuristics.
- Replaced fabricated pipeline stages/logs, synthetic sprint burndowns, and interpolated CFDs with authentic timeline, log, and revision APIs.
- Upgraded Repos/Policies/PRs (`DefaultBranch`, PR pagination), Access (ACLs, `subjectlookup`, deduplication), Agent Pools, Service Connections (`pipelinePermissions`), and Work Items (`$top=1000`, custom states).

### Executive Intelligence & DevSecOps (Phases 4 & 5)
- Added Executive Insights module with DORA metrics, project/org aggregation, methodology disclosures, freshness timestamps, CSV export, and zero-dependency OpenXML `.xlsx` generator.
- Added DevSecOps Security Posture module covering branch compliance, risky endpoints, GitHub Advanced Security alerts, and pipeline security scanner findings.

### UX, Enterprise Readiness & Marketplace Packaging (Phases 6, 7 & 8)
- Fixed dark-mode contrast, added WCAG keyboard navigation, ARIA states, sortable tables, widget layout customization modal, honest feedback export validation, and API retry triggers.
- Added `AzdoEnterpriseClient` with org/project cache isolation, HTTP 429 `Retry-After` backoff, `x-ms-continuationtoken` pagination, bounded concurrency, and redacted diagnostics.
- Integrated `AzdoExtensionAdapter`, local zero-CDN `chart-adapter.js`, `vss-extension.json`, `azure-pipelines.yml`, full documentation suite, and `.vsix` OPC packager.
