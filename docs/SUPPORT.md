# Support & Troubleshooting Guide

## Support Channels
- **Issue Tracker**: `https://github.com/KuldeepThakor4894/AzureDevOpsIntelligenceHub/issues`
- **Documentation**: See [INSTALLATION.md](./INSTALLATION.md), [CONFIGURATION.md](./CONFIGURATION.md), and [SECURITY.md](./SECURITY.md).

## Common Troubleshooting

### 1. "Insufficient Data" or "Unavailable" Metrics
- **Pipelines / Deployments**: Shown when no completed classic release `deploySteps` or YAML `environmentdeploymentrecords` exist within the selected reporting window, or when the signed-in token lacks `vso.release`.
- **Sprint Burndown / CFD**: Shown when the selected project has no current/recent Team Iteration configured or when `vso.work` revision history returns 0 items.
- **GitHub Advanced Security**: Requires Advanced Security to be enabled and licensed on the target repository plus `vso.advsec` read permissions. When disabled (`HTTP 404` / `403`), the DevSecOps module explicitly marks the integration as Unavailable rather than displaying misleading zeros.

### 2. HTTP 429 Throttling from Azure DevOps
- `AzdoEnterpriseClient` automatically honors `Retry-After` headers and applies bounded concurrency (`maxConcurrency = 6`) with exponential backoff. View request/throttle counts under **Session Diagnostics** (gear icon on Overview toolbar).

## Known Limitations
- Because all processing runs 100% client-side in your browser session with no server database, telemetry aggregation for organizations with very large work item or commit histories (`> 10,000` items per window) is bounded by configurable page limits (`maxContinuationPages = 25`, WIQL batch sizes) to keep browser memory responsive.
- Embedded `.vsix` builds require modern Chromium/Edge/Firefox browsers supporting Web Crypto API (`crypto.subtle`) and HTML5 Canvas.
