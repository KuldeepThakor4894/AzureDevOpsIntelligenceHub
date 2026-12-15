// Phase 7: Enterprise Readiness Tests (Multi-Org Isolation, 429 Retry, Pagination, Concurrency & Performance)
(function (T) {
  T.test('Phase 7.1: Enterprise cache isolates org/project/user keys and supports targeted invalidation', async (t) => {
    const client = window.AzdoEnterpriseClient;
    client.invalidateCache();
    client.resetTelemetry();
    client.configure({ cacheTtlMs: 30000, baseBackoffMs: 1, maxBackoffMs: 10 });

    window.AzdoSecurity.AuthManager.setSession({ org: 'org-alpha', token: 'pat-alpha', authType: 'pat' });

    const origFetch = window.fetch;
    let networkCalls = 0;
    window.fetch = async (url) => {
      networkCalls++;
      return {
        ok: true,
        status: 200,
        headers: { get: (k) => k.toLowerCase() === 'content-type' ? 'application/json' : '' },
        json: async () => ({ orgTag: url.includes('org-alpha') ? 'alpha' : 'beta', call: networkCalls })
      };
    };

    try {
      const a1 = await client.fetchJson('https://dev.azure.com/org-alpha/_apis/projects', { org: 'org-alpha', project: 'ProjA', userId: 'u1' });
      const a2 = await client.fetchJson('https://dev.azure.com/org-alpha/_apis/projects', { org: 'org-alpha', project: 'ProjA', userId: 'u1' });
      t.assertEqual(a1.call, a2.call, 'Second identical GET returns isolated cached payload');
      t.assertEqual(networkCalls, 1, 'Cache hit avoids redundant network call');

      const b1 = await client.fetchJson('https://dev.azure.com/org-beta/_apis/projects', { org: 'org-beta', project: 'ProjB', userId: 'u1' });
      t.assertEqual(networkCalls, 2, 'Different org misses org-alpha cache cleanly');
      t.assertEqual(b1.orgTag, 'beta');

      client.invalidateCache('org-alpha', 'ProjA');
      const a3 = await client.fetchJson('https://dev.azure.com/org-alpha/_apis/projects', { org: 'org-alpha', project: 'ProjA', userId: 'u1' });
      t.assertEqual(a3.call, 3, 'Invalidating org-alpha forces fresh fetch');

      const b2 = await client.fetchJson('https://dev.azure.com/org-beta/_apis/projects', { org: 'org-beta', project: 'ProjB', userId: 'u1' });
      t.assertEqual(b2.call, 2, 'Invalidating org-alpha preserves org-beta cache');
    } finally {
      window.fetch = origFetch;
      window.AzdoSecurity.AuthManager.clearSession('test-end');
      client.invalidateCache();
    }
  });

  T.test('Phase 7.2: Enterprise client handles HTTP 429 Retry-After and transient 503 with telemetry', async (t) => {
    const client = window.AzdoEnterpriseClient;
    client.invalidateCache();
    client.resetTelemetry();
    client.configure({ maxRetries: 3, baseBackoffMs: 1, maxBackoffMs: 5 });

    window.AzdoSecurity.AuthManager.setSession({ org: 'org-retry', token: 'pat-retry', authType: 'pat' });
    const origFetch = window.fetch;
    let attempts = 0;
    window.fetch = async () => {
      attempts++;
      if (attempts === 1) {
        return { ok: false, status: 429, statusText: 'Too Many Requests', headers: { get: (k) => k.toLowerCase() === 'retry-after' ? '0' : 'application/json' } };
      }
      if (attempts === 2) {
        return { ok: false, status: 503, statusText: 'Service Unavailable', headers: { get: () => 'application/json' } };
      }
      return {
        ok: true,
        status: 200,
        headers: { get: (k) => k.toLowerCase() === 'content-type' ? 'application/json' : '' },
        json: async () => ({ ok: true, attempts })
      };
    };

    try {
      const res = await client.fetchJson('https://dev.azure.com/org-retry/_apis/build/builds', { org: 'org-retry', bypassCache: true });
      t.assertEqual(res.ok, true, 'Succeeded after 429 + 503 retries');
      t.assertEqual(attempts, 3, 'Executed 3 total attempts');

      const tel = client.getTelemetry();
      t.assertEqual(tel.throttled429Count, 1, 'Recorded HTTP 429 throttle');
      t.assertEqual(tel.retryCount, 2, 'Recorded both retries in telemetry');
    } finally {
      window.fetch = origFetch;
      window.AzdoSecurity.AuthManager.clearSession('test-end');
      client.invalidateCache();
    }
  });

  T.test('Phase 7.3: Official x-ms-continuationtoken pagination collects all pages', async (t) => {
    const client = window.AzdoEnterpriseClient;
    client.invalidateCache();
    window.AzdoSecurity.AuthManager.setSession({ org: 'org-page', token: 'pat-page', authType: 'pat' });

    const origFetch = window.fetch;
    window.fetch = async (url) => {
      if (!url.includes('continuationToken=')) {
        return {
          ok: true,
          status: 200,
          headers: {
            get: (k) => {
              const lk = k.toLowerCase();
              if (lk === 'content-type') return 'application/json';
              if (lk === 'x-ms-continuationtoken') return 'tok-page-2';
              return '';
            }
          },
          json: async () => ({ value: [{ id: 1 }, { id: 2 }] })
        };
      }
      if (url.includes('continuationToken=tok-page-2')) {
        return {
          ok: true,
          status: 200,
          headers: {
            get: (k) => k.toLowerCase() === 'content-type' ? 'application/json' : ''
          },
          json: async () => ({ value: [{ id: 3 }] })
        };
      }
      throw new Error('Unexpected pagination URL: ' + url);
    };

    try {
      const res = await client.fetchAllPages('https://dev.azure.com/org-page/_apis/projects?api-version=7.1', { org: 'org-page', bypassCache: true });
      t.assertEqual(res.pagesFetched, 2, 'Fetched exactly 2 continuation pages');
      t.assertEqual(res.count, 3, 'Aggregated 3 items across pages');
      t.assertDeepEqual(res.value.map(v => v.id), [1, 2, 3]);
    } finally {
      window.fetch = origFetch;
      window.AzdoSecurity.AuthManager.clearSession('test-end');
      client.invalidateCache();
    }
  });

  T.test('Phase 7.4: Bounded concurrency runBounded respects max concurrency limit', async (t) => {
    const client = window.AzdoEnterpriseClient;
    let active = 0;
    let peak = 0;
    const tasks = Array.from({ length: 12 }, (_, idx) => async () => {
      active++;
      if (active > peak) peak = active;
      await new Promise(r => setTimeout(r, 8));
      active--;
      return idx * 2;
    });

    const outputs = await client.runBounded(tasks, 3);
    t.assert(peak <= 3, `Peak concurrency (${peak}) must stay <= 3`);
    t.assert(peak >= 2, `Should run tasks concurrently (peak=${peak})`);
    t.assertEqual(outputs.length, 12);
    t.assertEqual(outputs[11], 22);
  });

  T.test('Phase 7.5: Multi-organization history & performance validation on 1,500 analytics records', (t) => {
    localStorage.removeItem('ado_org_history');
    window.HubApp.recordOrgInHistory('org-one');
    window.HubApp.recordOrgInHistory('org-two');
    window.HubApp.recordOrgInHistory('invalid org!!');
    const orgs = window.HubApp.getKnownOrganizations();
    t.assertDeepEqual(orgs, ['org-two', 'org-one'], 'Multi-org history stores valid sanitized org slugs cleanly');

    const now = Date.now();
    const builds = Array.from({ length: 1000 }, (_, i) => ({
      id: i + 1,
      status: 'completed',
      result: i % 10 === 0 ? 'failed' : 'succeeded',
      startTime: new Date(now - (i + 2) * 900000).toISOString(),
      finishTime: new Date(now - (i + 1) * 900000).toISOString(),
      sourceBranch: i % 4 === 0 ? 'refs/heads/main' : 'refs/heads/feature/x'
    }));
    const prs = Array.from({ length: 300 }, (_, i) => ({
      pullRequestId: i + 1,
      status: 'completed',
      creationDate: new Date(now - 24 * 3600000).toISOString(),
      closedDate: new Date(now - 6 * 3600000).toISOString()
    }));
    const workItems = Array.from({ length: 200 }, (_, i) => ({
      id: i + 1,
      fields: { 'System.State': i % 2 === 0 ? 'Closed' : 'Active', 'Microsoft.VSTS.Common.ClosedDate': new Date(now - i * 3600000).toISOString() }
    }));

    const t0 = performance.now();
    const execMetrics = window.ExecutiveModule.computeProjectMetrics({
      project: 'PerfProj',
      days: 60,
      builds,
      releases: [],
      yamlDeployments: [],
      prs,
      workItems,
      policyConfigs: [{ isEnabled: true, isBlocking: true, settings: { scope: [{ repositoryId: 'r1', refName: 'refs/heads/main' }] } }],
      repos: [{ id: 'r1', name: 'Repo1', defaultBranch: 'refs/heads/main' }],
      endpoints: [{ id: 's1', name: 'SC1' }]
    });
    const elapsedMs = performance.now() - t0;

    t.assertEqual(execMetrics.buildsCount, 1000, 'Processed all 1000 builds');
    t.assert(elapsedMs < 1000, `1,500-record executive aggregation took ${elapsedMs.toFixed(1)}ms (< 1000ms)`);
  });
})(window.TestRunner);
