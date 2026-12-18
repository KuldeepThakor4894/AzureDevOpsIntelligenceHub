// Phase 10: ARM 401/429 Resilience, Azure Portal Blade Links, Auto-Refresh, Global Search & Redacted Diagnostics Tests
(function (T) {
  T.test('Phase 10.1: AppServicesModule surfaces ARM 401 token expiry cleanly, retries HTTP 429, and renders Azure Portal / TLS posture in Blade', async (t) => {
    window.AzdoSecurity.AuthManager.setSession({ org: 'contoso-org', token: 'pat-phase10', authType: 'pat' });
    window.AzdoSecurity.AzureMonitorAuth.setArmToken('expired-arm-token');

    const origFetch = window.fetch;
    let subAttempts = 0;

    try {
      // 1. Verify HTTP 429 Retry-After tolerance then HTTP 401 expiry notice
      window.fetch = async (url) => {
        if (url.includes('https://management.azure.com/subscriptions?')) {
          subAttempts++;
          if (subAttempts === 1) {
            return new Response(JSON.stringify({ error: 'TooManyRequests' }), {
              status: 429,
              headers: { 'Retry-After': '0' }
            });
          }
          return new Response(JSON.stringify({ error: { code: 'ExpiredAuthenticationToken' } }), { status: 401 });
        }
        return new Response(JSON.stringify({ value: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
      };

      await window.AppServicesModule.fetch('contoso-org', 'ABS-Dev', ['ABS-Dev']);
      t.assertEqual(subAttempts, 2, 'fetchArmJson retries transient HTTP 429 once before failing');
      t.assertEqual(window.AppServicesModule.armThrottleCount, 1, 'ARM HTTP 429 throttle counter incremented');
      t.assertEqual(window.AppServicesModule.armAuthExpired, true, 'ARM HTTP 401 sets armAuthExpired flag');
      const badgeText = document.getElementById('appSvcArmStatusBadge')?.textContent || '';
      t.assert(badgeText.includes('Expired (401)'), `ARM badge warns on expired token, got "${badgeText}"`);

      // 2. Verify HTTPS/TLS posture, Azure Portal deep link, and async Slots tab in BladeController
      window.AppServicesModule.armAuthExpired = false;
      window.fetch = async (url) => {
        if (url.includes('/slots?')) {
          return new Response(JSON.stringify({
            value: [
              { id: '/subscriptions/sub-1/resourceGroups/rg-abs/providers/Microsoft.Web/sites/abs-api/slots/staging', name: 'abs-api/staging', properties: { state: 'Running', defaultHostName: 'abs-api-staging.azurewebsites.net' } }
            ]
          }), { status: 200, headers: { 'content-type': 'application/json' } });
        }
        return new Response(JSON.stringify({ value: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
      };

      const matched = window.AppServicesModule.matchArmResourcesToProject({
        projectName: 'ABS-Dev',
        armWebSites: [{
          id: '/subscriptions/sub-1/resourceGroups/rg-abs/providers/Microsoft.Web/sites/abs-api',
          name: 'abs-api',
          type: 'Microsoft.Web/sites',
          kind: 'api',
          location: 'Central India',
          tags: { Project: 'ABS-Dev', Environment: 'Dev' },
          properties: {
            state: 'Running',
            defaultHostName: 'abs-api.azurewebsites.net',
            httpsOnly: true,
            siteConfig: { minTlsVersion: '1.2', linuxFxVersion: 'DOTNETCORE|8.0' }
          }
        }],
        armDatabases: [],
        devopsDiscovery: { resources: [], explicitRgs: new Set(), linkedSubs: new Set() },
        allProjectNames: ['ABS-Dev']
      });

      t.assertEqual(matched.length, 1);
      t.assertEqual(matched[0].httpsOnly, true);
      t.assertEqual(matched[0].minTlsVersion, '1.2');
      t.assertEqual(matched[0].azurePortalUrl, 'https://portal.azure.com/#resource/subscriptions/sub-1/resourceGroups/rg-abs/providers/Microsoft.Web/sites/abs-api');

      window.AppServicesModule.openResourceBlade(matched[0]);
      const bladeHtml = document.getElementById('bladeBody')?.innerHTML || '';
      t.assert(bladeHtml.includes('Enabled (HTTPS Only)'), 'Blade renders HTTPS-Only posture');
      t.assert(bladeHtml.includes('TLS 1.2'), 'Blade renders Min TLS version');
      t.assert(bladeHtml.includes('Open in Azure Portal'), 'Blade Overview links directly to Azure Portal');
      t.assert(!document.getElementById('btnBladeOpenAzurePortal').classList.contains('hidden'), 'Blade toolbar Azure Portal button visible');

      // Async Diagnostic Logs tab hydrates Deployment Slots
      window.BladeController.switchTab('logs');
      for (let i = 0; i < 20 && !(document.getElementById('bladeBody')?.innerHTML || '').includes('Deployment Slots'); i++) {
        await new Promise(r => setTimeout(r, 15));
      }
      t.assert((document.getElementById('bladeBody')?.innerHTML || '').includes('abs-api-staging.azurewebsites.net'), 'Async Blade logs tab displays ARM deployment slots');
    } finally {
      window.fetch = origFetch;
      window.BladeController.closeBlade();
      window.AppServicesModule.armAuthExpired = false;
      window.AppServicesModule.armThrottleCount = 0;
      window.AzdoSecurity.AzureMonitorAuth.clear();
      window.AzdoSecurity.AuthManager.clearSession('test_end');
    }
  });

  T.test('Phase 10.2: Global Search indexes across views, Diagnostics redacts secrets, and Auto-Refresh clears cleanly on Logout', async (t) => {
    window.AzdoSecurity.AuthManager.setSession({ org: 'contoso-org', token: 'super-secret-pat-value-9999', authType: 'pat' });
    window.HubApp.cachedProjects = [{ name: 'ABS-Dev' }];
    window.HubApp.cachedRepos = [{ name: 'abs-backend-repo', defaultBranch: 'refs/heads/main' }];
    window.AppServicesModule.allResources = [{
      project: 'ABS-Dev',
      id: '/subscriptions/sub-1/resourceGroups/rg-abs/providers/Microsoft.Web/sites/abs-pricing-api',
      name: 'abs-pricing-api',
      resourceType: 'API',
      environment: 'Dev',
      region: 'Central India'
    }];

    try {
      // 1. Global Search
      window.HubApp.openGlobalSearch();
      t.assert(!document.getElementById('globalSearchModal').classList.contains('hidden'), 'Global search modal opens');
      window.HubApp.renderGlobalSearchResults('pricing');
      const resultsHtml = document.getElementById('globalSearchResults').innerHTML;
      t.assert(resultsHtml.includes('abs-pricing-api'), 'Global search finds loaded App Service across views');

      // 2. Redacted Diagnostics payload & modal
      window.HubApp.openDiagnosticsModal();
      t.assert(!document.getElementById('diagnosticsModal').classList.contains('hidden'), 'Diagnostics modal opens');
      const diagJson = JSON.stringify(window.HubApp.buildDiagnosticsPayload());
      t.assert(!diagJson.includes('super-secret-pat-value-9999'), 'Diagnostics payload never leaks PAT or Bearer tokens');
      t.assert(diagJson.includes('contoso-org'), 'Diagnostics payload includes safe org metadata');

      // 3. PKCE request generation
      document.getElementById('entraClientId').value = '11111111-2222-3333-4444-555555555555';
      await window.HubApp.generateEntraPkceUrl();
      const pkceHtml = document.getElementById('entraPkceResult').innerHTML;
      t.assert(pkceHtml.includes('login.microsoftonline.com'), 'PKCE generator produces Microsoft Entra authorize link');

      // 4. Diagnostics button hidden on Home/Login screens, visible only after login (Step 3)
      window.HubApp.goToScreen(1);
      t.assert(document.getElementById('btnOpenDiagnostics').classList.contains('hidden'), 'Diagnostics button hidden on Home page');
      window.HubApp.goToScreen(2);
      t.assert(document.getElementById('btnOpenDiagnostics').classList.contains('hidden'), 'Diagnostics button hidden on Login page');
      window.AzdoSecurity.AuthManager.setSession({ org: 'contoso-org', token: 'super-secret-pat-value-9999', authType: 'pat' });
      window.HubApp.goToScreen(3);
      t.assert(!document.getElementById('btnOpenDiagnostics').classList.contains('hidden'), 'Diagnostics button shown after login on Step 3');

      // 5. Auto-Refresh timer schedules (10s, 30s, 1m, 5m), skips modal popup on unchosen repo scope, and clears cleanly on logout
      [10000, 30000, 60000, 300000].forEach(ms => {
        window.HubApp.configureAutoRefresh(ms);
        t.assert(window.HubApp.autoRefreshTimerId !== null, `Auto-refresh timer starts for ${ms}ms while authenticated`);
      });
      // Verify auto-refresh does not pop modal when repo dropdown has not been selected yet
      const pSel = document.getElementById('projectSelect');
      if (pSel) {
        pSel.innerHTML = '<option value="ABS-Dev">ABS-Dev</option>';
        pSel.value = 'ABS-Dev';
      }
      window.HubApp.cachedProjects = [{ id: 'p1', name: 'ABS-Dev' }];
      window.HubApp.currentView = 'repositories';
      const origInspectRepo = window.HubApp.execRepoInspect;
      let autoRepoCalled = false;
      window.HubApp.execRepoInspect = async () => { autoRepoCalled = true; };
      const rSel = document.getElementById('repoSelect');
      if (rSel) {
        rSel.innerHTML = '<option value="">-- Choose Repository --</option><option value="-- All Repositories --">-- All Repositories --</option>';
        rSel.value = '';
      }
      await window.HubApp.refreshActiveView(true);
      t.assertEqual(autoRepoCalled, true, 'Background auto-refresh invokes repo inspect instead of failing silently');
      t.assertEqual(rSel ? rSel.value : '', '-- All Repositories --', 'Background auto-refresh defaults unset repo scope to -- All Repositories --');
      window.HubApp.execRepoInspect = origInspectRepo;
      window.HubApp.logout();
      t.assertEqual(window.HubApp.autoRefreshTimerId, null, 'Logout cancels active auto-refresh timer cleanly');
      t.assert(document.getElementById('btnOpenDiagnostics').classList.contains('hidden'), 'Logout hides Diagnostics button again');
    } finally {
      document.getElementById('globalSearchModal')?.classList.add('hidden');
      document.getElementById('diagnosticsModal')?.classList.add('hidden');
      window.HubApp.configureAutoRefresh(0);
      window.AppServicesModule.allResources = [];
      window.HubApp.cachedRepos = [];
      window.HubApp.cachedProjects = [];
      window.AzdoSecurity.AuthManager.clearSession('test_end');
    }
  });

  T.test('Phase 10.3: Selecting a project in top #projectSelect automatically syncs and displays that project in #execScopeSelect', async (t) => {
    window.AzdoSecurity.AuthManager.setSession({ org: 'contoso-org', token: 'pat-sync-test', authType: 'pat' });
    const topSelect = document.getElementById('projectSelect');
    const execScope = document.getElementById('execScopeSelect');
    const prevTopHtml = topSelect.innerHTML;
    const prevTopVal = topSelect.value;
    const prevExecHtml = execScope.innerHTML;
    const prevExecVal = execScope.value;
    const prevProjects = window.HubApp.cachedProjects;
    const prevView = window.HubApp.currentView;
    const origFetch = window.fetch;

    window.fetch = async () => new Response(JSON.stringify({ value: [] }), { status: 200, headers: { 'content-type': 'application/json' } });

    try {
      window.HubApp.cachedProjects = [{ name: 'ABS-Dev' }, { name: 'EDS' }];
      window.HubApp.currentView = 'executive';
      topSelect.innerHTML = '<option value="">-- Choose Project --</option><option value="ABS-Dev">ABS-Dev</option><option value="EDS">EDS</option>';

      // Unselected project keeps Executive scope unselected (does not pre-select ABS-Dev)
      topSelect.value = '';
      window.HubApp.syncAllProjectDropdowns('');
      t.assertEqual(execScope.value, '', 'Executive Scope stays unselected when top Project is Choose Project');

      // Simulate stale report then verify selecting ABS-Dev clears Executive values until Run Executive Report is clicked
      window.ExecutiveModule.lastReport = { scope: 'project', projects: [{ project: 'OldProj' }] };
      topSelect.value = 'ABS-Dev';
      await window.HubApp.handleProjectSelect();
      t.assertEqual(execScope.value, 'ABS-Dev', 'Executive Scope automatically selects ABS-Dev matching top Project selector');
      t.assertEqual(execScope.options[execScope.selectedIndex]?.textContent, 'ABS-Dev', 'Executive Scope displays selected project name ABS-Dev');
      t.assertEqual(window.ExecutiveModule.lastReport, null, 'Executive KPI values remain cleared until Run Executive Report is clicked');
      t.assert(Array.from(execScope.options).some(o => o.value === 'org'), 'Executive Scope retains Organization-Wide option');

      topSelect.value = 'EDS';
      await window.HubApp.handleProjectSelect();
      t.assertEqual(execScope.value, 'EDS', 'Executive Scope updates immediately when switching top Project selector to EDS');
    } finally {
      window.fetch = origFetch;
      window.HubApp.currentView = prevView;
      window.HubApp.cachedProjects = prevProjects;
      topSelect.innerHTML = prevTopHtml;
      topSelect.value = prevTopVal;
      execScope.innerHTML = prevExecHtml;
      execScope.value = prevExecVal;
      window.AzdoSecurity.AuthManager.clearSession('test_end');
    }
  });

  T.test('Phase 10.4: DevSecOps Excel export invokes downloadXlsx cleanly and switchView auto-loads Executive/DevSecOps views', async (t) => {
    window.AzdoSecurity.AuthManager.setSession({ org: 'contoso-org', token: 'pat-phase10-4', authType: 'pat' });
    const origDownload = window.AzdoExport.downloadXlsx;
    const origFetch = window.fetch;
    const prevLastSummary = window.DevSecOpsModule.lastSummary;
    const prevFindings = window.DevSecOpsModule.filteredFindings;
    const topSelect = document.getElementById('projectSelect');
    const prevTopHtml = topSelect.innerHTML;
    const prevTopVal = topSelect.value;

    let exportedSheets = null;
    let execCalled = 0;
    let secCalled = 0;
    const origExec = window.HubApp.execExecutiveFetch;
    const origSec = window.HubApp.execDevSecOpsFetch;

    window.fetch = async () => new Response(JSON.stringify({ value: [] }), { status: 200, headers: { 'content-type': 'application/json' } });

    try {
      // 1. DevSecOps Excel export
      window.DevSecOpsModule.lastSummary = {
        project: 'ABS-Dev',
        severityCounts: { critical: 1, high: 2, medium: 0, low: 1 },
        remediationRatePct: 75,
        branchCompliancePct: 90
      };
      window.DevSecOpsModule.filteredFindings = [
        { severity: 'critical', domain: 'Secrets', title: 'Exposed Key', resource: 'repo-a', state: 'active', source: 'AdvSec', remediation: 'Rotate key' }
      ];
      window.AzdoExport.downloadXlsx = (sheets, fileName) => {
        exportedSheets = { sheets, fileName };
      };
      window.DevSecOpsModule.exportDevSecOpsExcel();
      t.assert(!!exportedSheets && exportedSheets.sheets.length === 2, 'DevSecOps Excel exports Summary and Findings worksheets');
      t.assert(exportedSheets.fileName.includes('AzureDevOps_DevSecOps_ABS-Dev'), 'Excel filename includes project slug');

      // 2. Executive waits for explicit Run Executive Report click; DevSecOps auto-loads
      topSelect.innerHTML = '<option value="ABS-Dev">ABS-Dev</option>';
      topSelect.value = 'ABS-Dev';
      window.ExecutiveModule.lastReport = null;
      window.DevSecOpsModule.lastSummary = null;
      window.HubApp.execExecutiveFetch = async () => { execCalled++; };
      window.HubApp.execDevSecOpsFetch = async () => { secCalled++; };

      window.HubApp.switchView('executive', false);
      window.HubApp.switchView('devsecops', false);
      t.assertEqual(execCalled, 0, 'Navigating to executive does NOT auto-load values before clicking Run Executive Report');
      t.assertEqual(secCalled, 1, 'Navigating to devsecops auto-loads audit when project is selected');
    } finally {
      window.AzdoExport.downloadXlsx = origDownload;
      window.HubApp.execExecutiveFetch = origExec;
      window.HubApp.execDevSecOpsFetch = origSec;
      window.fetch = origFetch;
      window.DevSecOpsModule.lastSummary = prevLastSummary;
      window.DevSecOpsModule.filteredFindings = prevFindings;
      topSelect.innerHTML = prevTopHtml;
      topSelect.value = prevTopVal;
      window.AzdoSecurity.AuthManager.clearSession('test_end');
    }
  });

  T.test('Phase 10.5: Entra ID PKCE redirect callback exchanges code for volatile Bearer token without persisting secrets', async (t) => {
    const orgInput = document.getElementById('targetOrg');
    const patInput = document.getElementById('targetPat');
    const prevOrg = orgInput?.value || '';
    const origFetch = window.fetch;
    const origConnect = window.HubApp.connectAndGoToStep3;

    let tokenExchangeBody = '';
    let connected = false;

    try {
      sessionStorage.setItem('azdo_entra_pkce_tx', JSON.stringify({
        codeVerifier: 'verifier-abc-123',
        state: 'pkce-state-xyz',
        tenantId: 'organizations',
        clientId: '11111111-2222-3333-4444-555555555555',
        redirectUri: 'http://localhost/index.html',
        createdAt: Date.now()
      }));
      if (orgInput) orgInput.value = 'contoso-org';

      window.fetch = async (url, init) => {
        if (String(url).includes('login.microsoftonline.com') && String(url).includes('/oauth2/v2.0/token')) {
          tokenExchangeBody = String(init?.body || '');
          return new Response(JSON.stringify({ access_token: 'entra-bearer-token-pkce-999' }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
          });
        }
        return new Response(JSON.stringify({ value: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
      };
      window.HubApp.connectAndGoToStep3 = async () => { connected = true; };

      const ok = await window.HubApp.handleEntraPkceCallback('?code=auth-code-777&state=pkce-state-xyz');
      t.assertEqual(ok, true, 'PKCE callback succeeds on valid code & state');
      t.assert(tokenExchangeBody.includes('code_verifier=verifier-abc-123'), 'PKCE token exchange includes code_verifier');
      t.assertEqual(connected, true, 'Connect workspace proceeds cleanly once Bearer token is acquired');
      t.assertEqual(sessionStorage.getItem('azdo_entra_pkce_tx'), null, 'Ephemeral PKCE transaction scrubbed from sessionStorage');
      t.assert(!JSON.stringify(localStorage).includes('entra-bearer-token-pkce-999'), 'Entra Bearer token never stored in localStorage');

      // Verify getAuthenticatedUser preserves underlying HTTP error diagnostic
      window.AzdoSecurity.AuthManager.setSession({ org: 'contoso-org', token: 'bad-token-123', authType: 'pat' });
      window.fetch = async () => new Response('Unauthorized', { status: 401, statusText: 'Unauthorized' });
      const failedUser = await window.HubApp.getAuthenticatedUser('contoso-org', window.HubApp.getAuthHeader());
      t.assertEqual(failedUser, null, 'Returns null when connectionData fails');
      t.assert((window.HubApp.lastAuthError || '').includes('401/203'), 'Records exact HTTP 401/203 error reason for user diagnostic');

      window.fetch = async () => new Response(JSON.stringify({
        authenticatedUser: { id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', descriptor: 'System:PublicAccess;aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', providerDisplayName: 'Anonymous' }
      }), { status: 200, headers: { 'content-type': 'application/json' } });
      const anonUser = await window.HubApp.getAuthenticatedUser('contoso-org', window.HubApp.getAuthHeader());
      t.assertEqual(anonUser, null, 'Rejects Anonymous PublicAccess identity from connectionData');
      t.assert((window.HubApp.lastAuthError || '').includes('Anonymous/PublicAccess'), 'Explains Anonymous/PublicAccess rejection clearly');
      window.AzdoSecurity.AuthManager.clearSession('test_end');
    } finally {
      sessionStorage.removeItem('azdo_entra_pkce_tx');
      window.fetch = origFetch;
      window.HubApp.connectAndGoToStep3 = origConnect;
      if (orgInput) orgInput.value = prevOrg;
      if (patInput) patInput.value = '';
    }
  });
})(window.TestRunner);
