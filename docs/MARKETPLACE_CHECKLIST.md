# Visual Studio Marketplace Readiness Checklist

| Item | Status | Verification Evidence |
| --- | --- | --- |
| Valid `vss-extension.json` (`manifestVersion: 1`) | Ready | Validated JSON, targets `Microsoft.VisualStudio.Services`, `public: false` |
| Publisher ID Configured Before Publish | Action Needed | Replace `"your-marketplace-publisher-id"` in `vss-extension.json` or pass `--publisher $(MARKETPLACE_PUBLISHER_ID)` in `azure-pipelines.yml` |
| Minimum Required Read-Only Scopes | Ready | Explicit read scopes only (`vso.code`, `vso.build`, `vso.release`, `vso.work`, `vso.graph`, `vso.security`, `vso.serviceendpoint`, `vso.agentpools`, `vso.advsec`) |
| Extension SDK Host Auth & Theme Sync | Ready | `js/ext-sdk-adapter.js` + `AzdoSecurity.AuthManager.tryExtensionHostAuth()` |
| Zero External CDN Script Dependencies | Ready | Self-contained `js/chart-adapter.js` + local CSS/SVG/PNG assets (CSP safe) |
| Zero Persistent Secret Storage | Ready | Verified static scan (`ado_pat` / `ado_saved` scrubbed) & automated security suite |
| Authentic Data / Honest Unavailable States | Ready | Verified across Phases 2–5 automated tests |
| Marketplace Assets (128px Icon + Screenshots) | Ready | `assets/marketplace/logo-128.png` + `assets/marketplace/screenshot-landing.png` |
| Overview, License/Terms, Privacy, Support Docs | Ready | `docs/MARKETPLACE_OVERVIEW.md`, `docs/TERMS.md`, `docs/PRIVACY.md`, `docs/SUPPORT.md` |
| Multistage CI/CD YAML (`azure-pipelines.yml`) | Ready | Security gate, Edge browser test suite, VSIX build, private publish, approval gate |
| Generated Beta `.vsix` Archive | Ready | Packaged in `dist/azure-devops-intelligence-hub-2.0.0.vsix` & validated |
