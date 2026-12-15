// Phase 9: Project-Wise Azure App Services, Databases & Azure Monitor Hit Analytics Tests
(function (T) {
  T.test('Phase 9.1: AppServicesModule discovers all 30 resources (25 API, 2 UI, 3 DBs) per project and aggregates Azure Monitor hits', async (t) => {
    window.AzdoSecurity.AuthManager.setSession({ org: 'contoso-org', token: 'pat-ado', authType: 'pat' });
    window.AzdoSecurity.AzureMonitorAuth.setArmToken('arm-bearer-secret-token');
    window.AzdoEnterpriseClient?.invalidateCache();

    // Verify ARM token is strictly volatile in memory (never written to browser storage)
    t.assert(!JSON.stringify(localStorage).includes('arm-bearer-secret-token'), 'ARM token must never persist in localStorage');
    t.assert(!JSON.stringify(sessionStorage).includes('arm-bearer-secret-token'), 'ARM token must never persist in sessionStorage');

    // Construct authentic ARM payload for ABS-Dev: 25 APIs + 2 UIs + 3 SQL Databases, plus Billing-Core: 1 API
    const apiSites = Array.from({ length: 25 }, (_, i) => ({
      id: `/subscriptions/sub-abs/resourceGroups/rg-abs-dev/providers/Microsoft.Web/sites/abs-service-api-${i + 1}`,
      name: `abs-service-api-${i + 1}`,
      type: 'Microsoft.Web/sites',
      kind: 'app,linux',
      location: 'Central India',
      tags: { Environment: 'Dev', Role: 'API' },
      properties: { state: 'Running', defaultHostName: `abs-service-api-${i + 1}.azurewebsites.net` }
    }));
    const uiSites = [
      {
        id: '/subscriptions/sub-abs/resourceGroups/rg-abs-dev/providers/Microsoft.Web/sites/abs-portal-ui',
        name: 'abs-portal-ui',
        type: 'Microsoft.Web/sites',
        kind: 'app',
        location: 'Central India',
        tags: { Environment: 'Dev', Role: 'UI' },
        properties: { state: 'Running', defaultHostName: 'abs-portal-ui.azurewebsites.net' }
      },
      {
        id: '/subscriptions/sub-abs/resourceGroups/rg-abs-dev/providers/Microsoft.Web/sites/abs-admin-frontend',
        name: 'abs-admin-frontend',
        type: 'Microsoft.Web/sites',
        kind: 'app',
        location: 'Central India',
        tags: { Environment: 'QA' },
        properties: { state: 'Stopped', defaultHostName: 'abs-admin-frontend.azurewebsites.net' }
      }
    ];
    const billingSite = {
      id: '/subscriptions/sub-bill/resourceGroups/rg-billing-prod/providers/Microsoft.Web/sites/billing-gateway-api',
      name: 'billing-gateway-api',
      type: 'Microsoft.Web/sites',
      kind: 'app',
      location: 'East US',
      tags: { Environment: 'Production' },
      properties: { state: 'Running', defaultHostName: 'billing-gateway-api.azurewebsites.net' }
    };
    const dbResources = [
      { id: '/subscriptions/sub-abs/resourceGroups/rg-abs-dev/providers/Microsoft.Sql/servers/abs-sql-srv/databases/ABS_CoreDB', name: 'abs-sql-srv/ABS_CoreDB', type: 'Microsoft.Sql/servers/databases', location: 'Central India', tags: { Environment: 'Dev' } },
      { id: '/subscriptions/sub-abs/resourceGroups/rg-abs-dev/providers/Microsoft.Sql/servers/abs-sql-srv/databases/ABS_PricingDB', name: 'abs-sql-srv/ABS_PricingDB', type: 'Microsoft.Sql/servers/databases', location: 'Central India', tags: { Environment: 'Dev' } },
      { id: '/subscriptions/sub-abs/resourceGroups/rg-abs-dev/providers/Microsoft.Sql/servers/abs-sql-srv/databases/master', name: 'abs-sql-srv/master', type: 'Microsoft.Sql/servers/databases', location: 'Central India' },
      { id: '/subscriptions/sub-abs/resourceGroups/rg-abs-dev/providers/Microsoft.DocumentDB/databaseAccounts/abs-cosmos-dev', name: 'abs-cosmos-dev', type: 'Microsoft.DocumentDB/databaseAccounts', location: 'Central India', tags: { Environment: 'Dev' }, properties: { provisioningState: 'Succeeded' } }
    ];

    const origFetch = window.fetch;
    window.fetch = async (url) => {
      if (url.includes('/ABS-Dev/_apis/serviceendpoint/endpoints')) {
        return new Response(JSON.stringify({ value: [{ id: 'ep1', data: { subscriptionId: 'sub-abs', scope: '/subscriptions/sub-abs/resourceGroups/rg-abs-dev' } }] }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/Billing-Core/_apis/serviceendpoint/endpoints')) {
        return new Response(JSON.stringify({ value: [{ id: 'ep2', data: { subscriptionId: 'sub-bill', scope: '/subscriptions/sub-bill/resourceGroups/rg-billing-prod' } }] }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('https://management.azure.com/subscriptions?')) {
        return new Response(JSON.stringify({ value: [{ subscriptionId: 'sub-abs' }, { subscriptionId: 'sub-bill' }] }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/subscriptions/sub-abs/providers/Microsoft.Web/sites')) {
        return new Response(JSON.stringify({ value: [...apiSites, ...uiSites] }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/subscriptions/sub-bill/providers/Microsoft.Web/sites')) {
        return new Response(JSON.stringify({ value: [billingSite] }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/subscriptions/sub-abs/resources')) {
        return new Response(JSON.stringify({ value: dbResources }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/subscriptions/sub-bill/resources')) {
        return new Response(JSON.stringify({ value: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/providers/Microsoft.Sql/servers/abs-sql-srv/databases/') && !url.includes('/metrics')) {
        return new Response(JSON.stringify({ properties: { status: 'Online' } }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/providers/microsoft.insights/metrics')) {
        if (url.includes('Microsoft.Web/sites')) {
          return new Response(JSON.stringify({
            value: [
              { name: { value: 'Requests' }, unit: 'Count', timeseries: [{ data: [{ timeStamp: '2026-12-14T00:00:00Z', total: 100 }] }] },
              { name: { value: 'Http2xx' }, unit: 'Count', timeseries: [{ data: [{ timeStamp: '2026-12-14T00:00:00Z', total: 95 }] }] },
              { name: { value: 'Http4xx' }, unit: 'Count', timeseries: [{ data: [{ timeStamp: '2026-12-14T00:00:00Z', total: 4 }] }] },
              { name: { value: 'Http5xx' }, unit: 'Count', timeseries: [{ data: [{ timeStamp: '2026-12-14T00:00:00Z', total: 1 }] }] },
              { name: { value: 'AverageResponseTime' }, unit: 'Seconds', timeseries: [{ data: [{ timeStamp: '2026-12-14T00:00:00Z', average: 0.125 }] }] }
            ]
          }), { status: 200, headers: { 'content-type': 'application/json' } });
        }
        return new Response(JSON.stringify({
          value: [
            { name: { value: 'connection_successful' }, unit: 'Count', timeseries: [{ data: [{ timeStamp: '2026-12-14T00:00:00Z', total: 50 }] }] },
            { name: { value: 'TotalRequests' }, unit: 'Count', timeseries: [{ data: [{ timeStamp: '2026-12-14T00:00:00Z', total: 50 }] }] }
          ]
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response(JSON.stringify({ value: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
    };

    try {
      await window.AppServicesModule.fetch('contoso-org', 'ABS-Dev', ['ABS-Dev', 'Billing-Core']);
      const absProj = window.AppServicesModule.projectsData.find(p => p.project === 'ABS-Dev');
      const billProj = window.AppServicesModule.projectsData.find(p => p.project === 'Billing-Core');

      t.assert(!!absProj && !!billProj, 'Both authorized projects discovered separately');
      t.assertEqual(absProj.apiApps.length, 25, 'ABS-Dev must display all 25 API App Services');
      t.assertEqual(absProj.uiApps.length, 2, 'ABS-Dev must display all 2 UI App Services');
      t.assertEqual(absProj.databases.length, 3, 'ABS-Dev must display 3 Databases (excluding master)');
      t.assertEqual(billProj.apiApps.length, 1, 'Billing-Core stays isolated with 1 API App Service');

      // 28 App Services * 100 + 3 DB * 50 = 2950 total hits across both projects
      t.assertEqual(document.getElementById('appSvcValApis').textContent, '26');
      t.assertEqual(document.getElementById('appSvcValUis').textContent, '2');
      t.assertEqual(document.getElementById('appSvcValDbs').textContent, '3');
      t.assertEqual(document.getElementById('appSvcValTotal').textContent, '31');
      t.assertEqual(document.getElementById('appSvcValHits').textContent, '2,950');

      const firstApi = absProj.apiApps[0];
      t.assertEqual(firstApi.metrics.avgResponseTimeMs, 125, 'Seconds unit converted to ms (0.125s -> 125ms)');
      t.assertEqual(firstApi.metrics.http4xx, 4);
      t.assertEqual(firstApi.metrics.http5xx, 1);

      // Test environment & type filters
      window.AppServicesModule.filters.project = 'ABS-Dev';
      window.AppServicesModule.filters.environment = 'QA';
      window.AppServicesModule.applyFiltersAndRender();
      t.assertEqual(document.getElementById('appSvcValTotal').textContent, '1', 'QA filter narrows to 1 QA UI App Service');

      // Reset filters and test search + clearSession cleanup
      window.AppServicesModule.filters.project = 'all';
      window.AppServicesModule.filters.environment = 'all';
      window.AppServicesModule.filters.resourceType = 'Database';
      window.AppServicesModule.applyFiltersAndRender();
      t.assertEqual(document.getElementById('appSvcValDbs').textContent, '3', 'Type=Database filter shows 3 databases');

      window.AzdoSecurity.AuthManager.clearSession('test_logout');
      t.assertEqual(window.AzdoSecurity.AzureMonitorAuth.isArmAuthenticated(), false, 'Logout clears volatile ARM token');
    } finally {
      window.fetch = origFetch;
      window.AppServicesModule.filters = { project: 'all', environment: 'all', resourceType: 'all', search: '', timeRange: '7d', dateFrom: null, dateTo: null };
      window.AzdoEnterpriseClient?.invalidateCache();
    }
  });

  T.test('Phase 9.2: AppServicesModule shows Unavailable metrics cleanly when ARM/Monitor is disconnected (no dummy hits)', async (t) => {
    window.AzdoSecurity.AuthManager.setSession({ org: 'contoso-org', token: 'pat-ado', authType: 'pat' });
    window.AzdoSecurity.AzureMonitorAuth.clear();
    window.AzdoEnterpriseClient?.invalidateCache();

    const origFetch = window.fetch;
    window.fetch = async (url) => {
      if (url.includes('/_apis/release/definitions')) {
        return new Response(JSON.stringify({
          value: [{
            name: 'Rel-Core',
            environments: [{
              name: 'Production',
              deployPhases: [{
                workflowTasks: [{
                  enabled: true,
                  inputs: { WebAppName: 'orders-api-prod', ResourceGroupName: 'rg-orders-prod' }
                }]
              }]
            }]
          }]
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response(JSON.stringify({ value: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
    };

    try {
      await window.AppServicesModule.fetch('contoso-org', 'Orders', ['Orders']);
      const proj = window.AppServicesModule.projectsData.find(p => p.project === 'Orders');
      t.assertEqual(proj.apiApps.length, 1, 'Discovered orders-api-prod from Azure DevOps Release Definition');
      t.assertEqual(proj.apiApps[0].environment, 'Production');
      t.assertEqual(document.getElementById('appSvcValHits').textContent, 'Unavailable', 'Hits must render Unavailable when ARM/Monitor is not connected');
      t.assert(!document.getElementById('appSvcTrendNotice').classList.contains('hidden'), 'Trend notice informs user when Azure Monitor is not connected');
    } finally {
      window.fetch = origFetch;
      window.AzdoSecurity.AuthManager.clearSession('test_end');
    }
  });

  T.test('Phase 9.3: AppServicesModule buttons & controls are bound immediately on HubApp initialization before fetch', (t) => {
    window.AppServicesModule.eventsBound = false;
    window.AppServicesModule.allResources = [];
    window.AppServicesModule.initEvents();
    t.assertEqual(window.AppServicesModule.eventsBound, true, 'AppServicesModule.initEvents binds eagerly');

    const timeSelect = document.getElementById('appSvcTimeRangeSelect');
    const customGrp = document.getElementById('appSvcCustomRangeGroup');
    if (timeSelect && !Array.from(timeSelect.options).some(o => o.value === 'custom')) {
      const opt = document.createElement('option');
      opt.value = 'custom';
      timeSelect.appendChild(opt);
    }
    timeSelect.value = 'custom';
    timeSelect.dispatchEvent(new Event('change'));
    t.assertEqual(window.AppServicesModule.filters.timeRange, 'custom', 'Window filter change updates state before fetch');
    t.assert(!customGrp.classList.contains('hidden'), 'Custom date range inputs unhide immediately when selected');

    // Reset custom range state
    timeSelect.value = '7d';
    timeSelect.dispatchEvent(new Event('change'));
  });

  T.test('Phase 9.4: Selected project scopes App Services & DB discovery strictly to active project until All Projects is chosen', async (t) => {
    window.AzdoSecurity.AuthManager.setSession({ org: 'contoso-org', token: 'phase9-4-token-xyz12345', authType: 'pat' });
    window.AzdoSecurity.AzureMonitorAuth.setArmToken('eyJ0eXAiOiJKV1QiLCJhbGciOiJIUzI1NiJ9.mock.arm');
    window.AzdoEnterpriseClient?.invalidateCache();

    const orgInput = document.getElementById('orgInput');
    const prevOrgVal = orgInput ? orgInput.value : '';
    if (orgInput) orgInput.value = 'contoso-org';

    const projSelect = document.getElementById('projectSelect');
    const prevOptionsHtml = projSelect.innerHTML;
    const prevValue = projSelect.value;
    const prevCachedProjects = window.HubApp.cachedProjects;
    const origFetch = window.fetch;

    projSelect.innerHTML = '<option value="ABS-Dev">ABS-Dev</option><option value="EDS">EDS</option>';
    projSelect.value = 'ABS-Dev';
    window.HubApp.cachedProjects = [{ name: 'ABS-Dev' }, { name: 'EDS' }];
    window.AppServicesModule.userSelectedAll = false;
    window.AppServicesModule.fetchedScopeKey = '';
    window.AppServicesModule.filters.project = 'ABS-Dev';
    window.AppServicesModule.initEvents();

    window.fetch = async (url) => {
      if (url.includes('/ABS-Dev/_apis/serviceendpoint/endpoints')) {
        return new Response(JSON.stringify({ value: [{ id: 'ep-abs', data: { subscriptionId: 'sub-1', scope: '/subscriptions/sub-1/resourceGroups/rg-abs-dev' } }] }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/EDS/_apis/serviceendpoint/endpoints')) {
        return new Response(JSON.stringify({ value: [{ id: 'ep-eds', data: { subscriptionId: 'sub-1', scope: '/subscriptions/sub-1/resourceGroups/rg-eds-dev' } }] }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('https://management.azure.com/subscriptions?')) {
        return new Response(JSON.stringify({ value: [{ subscriptionId: 'sub-1' }] }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/providers/Microsoft.Web/sites')) {
        return new Response(JSON.stringify({
          value: [
            { id: '/subscriptions/sub-1/resourceGroups/rg-abs-dev/providers/Microsoft.Web/sites/abs-api-1', name: 'abs-api-1', type: 'Microsoft.Web/sites', kind: 'api', location: 'Central India', properties: { state: 'Running', defaultHostName: 'abs-api-1.azurewebsites.net' } },
            { id: '/subscriptions/sub-1/resourceGroups/rg-eds-dev/providers/Microsoft.Web/sites/eds-api-1', name: 'eds-api-1', type: 'Microsoft.Web/sites', kind: 'api', location: 'Central India', properties: { state: 'Running', defaultHostName: 'eds-api-1.azurewebsites.net' } }
          ]
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/providers/Microsoft.Sql/servers?')) {
        return new Response(JSON.stringify({
          value: [
            { id: '/subscriptions/sub-1/resourceGroups/rg-abs-dev/providers/Microsoft.Sql/servers/abs-sql-srv', name: 'abs-sql-srv', location: 'Central India' }
          ]
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/providers/Microsoft.Sql/servers/abs-sql-srv/databases?')) {
        return new Response(JSON.stringify({
          value: [
            { id: '/subscriptions/sub-1/resourceGroups/rg-abs-dev/providers/Microsoft.Sql/servers/abs-sql-srv/databases/ABS_CoreDB', name: 'ABS_CoreDB', type: 'Microsoft.Sql/servers/databases', location: 'Central India', properties: { status: 'Online' } },
            { id: '/subscriptions/sub-1/resourceGroups/rg-abs-dev/providers/Microsoft.Sql/servers/abs-sql-srv/databases/master', name: 'master', type: 'Microsoft.Sql/servers/databases', location: 'Central India', properties: { status: 'Online' } }
          ]
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/providers/Microsoft.DBforPostgreSQL/flexibleServers?')) {
        return new Response(JSON.stringify({
          value: [
            { id: '/subscriptions/sub-1/resourceGroups/rg-eds-dev/providers/Microsoft.DBforPostgreSQL/flexibleServers/eds-pg-1', name: 'eds-pg-1', type: 'Microsoft.DBforPostgreSQL/flexibleServers', location: 'Central India', properties: { state: 'Ready' } }
          ]
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response(JSON.stringify({ value: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
    };

    try {
      await window.HubApp.execAppServicesFetch();
      t.assertEqual(window.AppServicesModule.fetchedScopeKey, 'ABS-Dev', 'Single-project scope recorded');
      t.assertEqual(window.AppServicesModule.projectsData.length, 1, 'Only ABS-Dev project displayed when ABS-Dev is selected');
      t.assertEqual(window.AppServicesModule.projectsData[0].project, 'ABS-Dev');
      t.assertEqual(document.getElementById('appSvcProjectFilter').value, 'ABS-Dev', 'Project filter synced to ABS-Dev');
      t.assertEqual(document.getElementById('appSvcValApis').textContent, '1', 'Only ABS-Dev API App Service counted');
      t.assertEqual(document.getElementById('appSvcValDbs').textContent, '1', 'SQL Database from /servers/databases counted (excluding master)');
      t.assertEqual(document.getElementById('appSvcValTotal').textContent, '2', 'Only ABS-Dev resources counted');

      const dbRes = window.AppServicesModule.projectsData[0].databases[0];
      t.assertEqual(dbRes.name, 'ABS_CoreDB');
      t.assertEqual(dbRes.serverName, 'abs-sql-srv');
      t.assertEqual(dbRes.status, 'Online');

      // Explicit switch to All Authorized Projects triggers all-projects fetch
      const filterEl = document.getElementById('appSvcProjectFilter');
      filterEl.value = 'all';
      filterEl.dispatchEvent(new Event('change'));
      // Wait briefly for async HubApp.execAppServicesFetch() triggered by change event
      for (let i = 0; i < 30 && window.AppServicesModule.fetchedScopeKey !== 'all'; i++) {
        await new Promise(r => setTimeout(r, 25));
      }
      t.assertEqual(window.AppServicesModule.fetchedScopeKey, 'all', 'Switching filter to all fetches all authorized projects');
      t.assertEqual(window.AppServicesModule.projectsData.length, 2, 'Both ABS-Dev and EDS displayed under All Authorized Projects');
      t.assertEqual(document.getElementById('appSvcValApis').textContent, '2');
      t.assertEqual(document.getElementById('appSvcValDbs').textContent, '2');
      t.assertEqual(document.getElementById('appSvcValTotal').textContent, '4');
    } finally {
      window.fetch = origFetch;
      if (orgInput) orgInput.value = prevOrgVal;
      window.HubApp.cachedProjects = prevCachedProjects;
      projSelect.innerHTML = prevOptionsHtml;
      projSelect.value = prevValue;
      window.AppServicesModule.userSelectedAll = false;
      window.AppServicesModule.fetchedScopeKey = '';
      window.AppServicesModule.filters.project = 'all';
      window.AzdoSecurity.AzureMonitorAuth.clear();
      window.AzdoSecurity.AuthManager.clearSession('test_end');
    }
  });
})(window.TestRunner);
