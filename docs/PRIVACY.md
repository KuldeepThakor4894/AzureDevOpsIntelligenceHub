# Privacy Policy

**Effective Date:** December 10, 2026

Azure DevOps Intelligence Hub & Executive Insights ("the Extension") is a client-side static web extension that executes entirely within your browser inside Azure DevOps or your local origin.

1. **No External Data Transmission**: The Extension does not collect, store, transmit, or sell personal information, telemetry, source code, work items, tokens, or organizational metrics to any third-party backend or publisher server.
2. **Direct API Communication**: Requests communicate directly from your browser to official Microsoft Azure DevOps endpoints (`dev.azure.com`, `vsrm.dev.azure.com`, `vssps.dev.azure.com`, `advsec.dev.azure.com`).
3. **Zero Credential Persistence**: Tokens and Personal Access Tokens (PATs) are kept only in volatile in-memory JavaScript closures for your active session and are scrubbed upon logout, idle timeout, or page reload. Non-secret preferences (UI theme, widget layout visibility, and optional remembered organization slug list) use standard browser `localStorage`.
4. **Sanitized Exports**: CSV, OpenXML `.xlsx`, JSON payload copies, and user-initiated feedback diagnostic downloads automatically apply secret redaction and CSV formula injection neutralization.
