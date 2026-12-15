# Security Architecture & Audit Documentation

## Credential & Session Controls
- **No Persistent Token Storage**: Legacy `ado_pat` / `ado_saved` keys are actively removed on startup and connect (`AzdoSecurity.AuthManager.scrubLegacyPersistentSecrets()`). Active tokens live exclusively in private closure scope inside `js/security.js`.
- **Inactivity Timeout & Abort Handling**: Default 30-minute idle expiration clears credentials and aborts all active `AbortController` requests.
- **Supported Authentication**:
  - Azure DevOps Extension SDK Host Token (`window.SDK.getAccessToken()` / `window.VSS.getAccessToken()`)
  - Microsoft Entra ID Bearer (`Authorization: Bearer ...`)
  - Session-only PAT (`Basic` base64 header computed only in memory)

## XSS, CSV Injection & Secret Redaction Controls
- **HTML Escaping**: All untrusted Azure DevOps strings (repository names, work item titles, PR descriptions, build log excerpts, security group names, service endpoint metadata) pass through `AzdoSecurity.escapeHtml()` before DOM insertion.
- **URL Validation**: External links use `AzdoSecurity.sanitizeUrl()` restricting schemes to `https:` / `http:` and neutralizing `javascript:`/`data:` payloads. Legacy `href="javascript:void(0)"` attributes were eliminated.
- **Formula Injection (CWE-1236)**: `AzdoSecurity.sanitizeCsvCell()` prefixes leading `=`, `+`, `-`, `@`, `\t`, `\r` across both CSV downloads and OpenXML `.xlsx` worksheets.
- **Secret Redaction**: `AzdoSecurity.redactText()` and `redactSensitiveObject()` strip `Basic`/`Bearer` headers, `token=`, `secret=`, `clientSecret`, and `accessToken` fields across diagnostic build logs, Blade JSON copy, and feedback reports.

## Access Control & Organization Isolation
- Organization Administrator privilege checks validate exclusively against exact descriptor or `originId` GUID matches (never spoofing-prone `displayName`).
- Cache keys in `AzdoEnterpriseClient` isolate strictly by `(org, project, userId, method, url)`, and switching organizations or signing out invalidates cached responses.
