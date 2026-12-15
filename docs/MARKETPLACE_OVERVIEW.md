# Azure DevOps Intelligence Hub & Executive Insights

**Azure DevOps Intelligence Hub & Executive Insights** delivers real-time project telemetry, engineering governance, DORA executive KPIs, and DevSecOps security posture directly inside Azure DevOps or as a secure zero-backend client application.

## Key Capabilities

- **Project Overview & Authentic Sprint Analytics**: Project health scorecards, build vs. deployment outcomes, authentic work item revision burndown charts, and revision-derived Cumulative Flow Diagrams (no synthetic interpolation).
- **Executive DORA Intelligence**: Deployment Frequency, Lead Time for Changes, Change Failure Rate, Mean Time to Recovery (MTTR), pipeline success rates, branch policy compliance, and service connection security posture with CSV & native OpenXML `.xlsx` exports.
- **DevSecOps Security Posture**: Aggregates branch protection compliance, service connection risks (expired secrets, shared pipeline authorizations), GitHub Advanced Security for Azure DevOps alerts (when enabled), and pipeline security scanner findings (Trivy, Checkov, tfsec, Sonar, CredScan, SARIF).
- **Pipeline Build vs. Release Separation**: Distinguishes build execution from classic Release Environment (`deploySteps`) and YAML Environment (`environmentdeploymentrecords`) deployments, retrieving real build timeline stages and sanitized diagnostic logs.
- **Git Repositories, PRs, Policies, Work Items, Identities & Infrastructure**: Complete visibility across branch policies, pull requests, contributor activity, ACL security permissions, agent pool runner health, and cloud service connections.

## Zero-Telemetry & Privacy Guarantee

All Azure DevOps REST calls execute directly from your browser session to `dev.azure.com` / `vsrm.dev.azure.com` / `vssps.dev.azure.com` using Extension SDK host tokens, Microsoft Entra ID OAuth Bearer tokens, or memory-only session PATs. Tokens are never persisted to `localStorage` or external servers.
