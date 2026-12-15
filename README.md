# Azure DevOps Intelligence Hub & Executive Insights

> **Unified Enterprise Repository Matrix, Branch Policy Compliance, Executive DORA KPIs, DevSecOps Security Posture & CI/CD Telemetry**

An authentic **Microsoft Azure Portal-themed** intelligence platform and Visual Studio Marketplace extension engineered to audit and visualize Azure DevOps organizations and projects with the **"Blade & Canvas"** layout architecture.

![Azure Theme](https://img.shields.io/badge/Theme-Microsoft%20Azure%20Portal-0078d4?style=flat&logo=microsoftazure)
![DevOps](https://img.shields.io/badge/Platform-Azure%20DevOps-005a9e?style=flat&logo=azuredevops)
![Architecture](https://img.shields.io/badge/Architecture-Blade%20%26%20Canvas-107c10?style=flat)

---

## Key Features

- **Executive Intelligence (DORA Metrics)**: Measure Deployment Frequency, Lead Time for Changes, Change Failure Rate, MTTR, pipeline success rates, build duration trends, branch policy compliance, and service connection security posture with CSV & native OpenXML `.xlsx` exports.
- **DevSecOps Security Posture**: Audit branch protection compliance, risky service connections, GitHub Advanced Security for Azure DevOps alerts, and pipeline security scanner findings (Trivy, Checkov, tfsec, Sonar, CredScan, SARIF).
- **Project Security Groups, ACLs & Permissions**: Audit project security groups, inherited/explicit ACL actions across namespaces, service principals, and deduplicated role memberships.
- **Branch Policies, Repos & Pull Requests**: Verify branch protection policies against real `defaultBranch` refs, track stale branches, and inspect paginated pull requests.
- **Unified Build vs. Release Delivery & Interactive Blades**: Separate CI builds (`build_only`) from real classic Release `deploySteps` and YAML `environmentdeploymentrecords`, inspect genuine build timelines/logs (with secret redaction), agent pools, and service connection authorizations.
- **Authentic Sprint Burndown, CFD & Backlog Analytics**: Reconstruct sprint burndown curves and cumulative flow diagrams from real work item revision history, with transparent `"Unavailable"` / `"Insufficient Data"` states.
- **Enterprise Security & Resilience**: Closure-only token storage (no `localStorage` PAT persistence), Extension SDK / Entra ID Bearer / session-PAT auth, org/project-isolated caching, HTTP 429 `Retry-After` backoff, `x-ms-continuationtoken` pagination, and CWE-1236 export neutralization.

---

## Quick Start & Packaging

1. **Run locally (Standalone Web Mode)**:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\server.ps1
   ```
   Open `http://localhost:5500/index.html` in Microsoft Edge or Google Chrome, then authenticate with a Microsoft Entra ID Bearer token or session-only PAT.

2. **Package as Azure DevOps Marketplace `.vsix`**:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\scripts\package-vsix.ps1
   ```
   Produces a validated private beta archive in `dist/azure-devops-intelligence-hub-2.0.0.vsix`.

3. **Run Automated Browser Verification Suite**:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\tests\run-tests.ps1
   ```

---

## Enterprise & Marketplace Documentation

- [Marketplace Overview](docs/MARKETPLACE_OVERVIEW.md)
- [Installation Guide](docs/INSTALLATION.md)
- [Configuration & Minimum Scopes](docs/CONFIGURATION.md)
- [Security Architecture](docs/SECURITY.md)
- [Privacy Policy](docs/PRIVACY.md)
- [Terms of Use](docs/TERMS.md)
- [Support & Known Limitations](docs/SUPPORT.md)
- [Marketplace Readiness Checklist](docs/MARKETPLACE_CHECKLIST.md)
- [Changelog](CHANGELOG.md)

---

## Design System

- **Master Canvas**: Deep Azure Space (`#0b121c`) or Executive Bright (`#f0f4f9`).
- **Surface Panels**: Frosted card layers with crisp 1px borders (`#283648` / `#dbe4ee`).
- **Brand Colors**: Microsoft Azure Blue (`#0078d4`), Emerald Green (`#107c10`), Crimson Red (`#d13438`), Vivid Amber (`#ea580c`), Royal Purple (`#7c3aed`).

---

## License
MIT License — see [TERMS.md](docs/TERMS.md).
