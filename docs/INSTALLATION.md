# Installation Guide

## Option A: Install as a Private Azure DevOps Marketplace Extension

1. Obtain a Visual Studio Marketplace Publisher ID at `https://marketplace.visualstudio.com/manage`.
2. Build or download the `.vsix` package (e.g., `dist/azure-devops-intelligence-hub-2.0.0.vsix` or using `tfx extension create --manifest-globs vss-extension.json --publisher <your-publisher>`).
3. Upload the private `.vsix` package in the Marketplace Publisher portal and click **Share** to grant access to your test Azure DevOps organization(s).
4. In your Azure DevOps organization (`https://dev.azure.com/<your-org>`), open **Organization Settings -> Extensions -> Shared**, select **Azure DevOps Intelligence Hub & Executive Insights**, and click **Install**.
5. Grant the requested read scopes (`vso.code`, `vso.build`, `vso.release`, `vso.work`, `vso.graph`, `vso.security`, `vso.serviceendpoint`, `vso.agentpools`, `vso.advsec`).
6. Open any project and select **Intelligence Hub** in the project navigation or **Executive Intelligence Hub** under Organization Settings.

## Option B: Local / Standalone Web Deployment

1. Serve the repository over HTTPS (recommended) or locally using the included PowerShell static server:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\server.ps1
   ```
2. Open `http://localhost:5500/index.html` in Microsoft Edge or Google Chrome.
3. Choose Microsoft Entra ID Bearer Token or Session-Only PAT (`Basic`) on the authentication step.
