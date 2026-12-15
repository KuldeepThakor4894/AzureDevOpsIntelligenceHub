# Configuration & Permissions Guide

## Minimum Required Azure DevOps Scopes (Least Privilege)

| Module / Capability | Required Scope | Purpose |
| --- | --- | --- |
| Project & Repo Analytics | `vso.code` | Repositories, branches, PRs, commits, branch policies |
| Pipeline Runs & Logs | `vso.build` | Build definitions, runs, timeline stages, logs, artifacts |
| Classic Release Deployments | `vso.release` | Release environment statuses and `deploySteps` |
| Work Items & Sprint Metrics | `vso.work` | WIQL backlog queries, sprint iterations, revision history |
| Identity & Group Discovery | `vso.graph` | Security groups, memberships, service principals |
| ACL / Permission Inheritance | `vso.security` | Security namespaces and explicit/inherited ACL bits |
| Service Connections Audit | `vso.serviceendpoint` | Endpoints and per-pipeline authorization checks |
| Agent Pools & Runners | `vso.agentpools` | Pool lists, hosted/self-hosted agent status and versions |
| GitHub Advanced Security (Optional) | `vso.advsec` | Secret, dependency, and code scanning alerts (if licensed) |

## Authentication Modes

1. **Azure DevOps Extension Host (`window.SDK` / `window.VSS`)**: Automatically acquires short-lived app tokens from Azure DevOps when installed inside an organization.
2. **Microsoft Entra ID OAuth Bearer Token**: Paste a user/service token scoped to Azure DevOps (`499b84ac-1321-427f-aa17-267ca6975798/.default`) or configure PKCE client parameters cleanly via `AzdoSecurity.AuthManager.buildEntraPkceAuthRequest`.
3. **Session-Only PAT**: Held strictly inside private JS closure memory and scrubbed on logout, timeout (default 30 minutes idle), or tab unload. Never persisted to `localStorage`.

## Runtime Tuning (`AzdoEnterpriseClient.configure`)

- `maxConcurrency` (default `6`, range `1–20`)
- `cacheTtlMs` (default `60000` ms)
- `maxRetries` (default `3`, applies to HTTP `429` / `502–504` with `Retry-After` honoring)
- `maxContinuationPages` (default `25` pages per paginated API endpoint)
