(function (T) {
  'use strict';

  T.test('Phase 2.1: PipelineModule distinguishes build_only from deployed and rejects branch-heuristic overwrite', async () => {
    window.AzdoSecurity.AuthManager.setSession({ org: 'test-org', token: 'pat-123', authType: 'pat' });
    const origFetch = window.fetch;
    window.fetch = async (url) => {
      if (url.includes('/_apis/build/builds?')) {
        return new Response(JSON.stringify({
          value: [
            {
              id: 101,
              buildNumber: '20261210.1',
              result: 'succeeded',
              status: 'completed',
              sourceBranch: 'refs/heads/main',
              definition: { id: 10, name: 'CI-Only-Pipeline' },
              startTime: '2026-12-09T10:00:00Z',
              finishTime: '2026-12-09T10:02:00Z'
            },
            {
              id: 102,
              buildNumber: '20261210.2',
              result: 'succeeded',
              status: 'completed',
              sourceBranch: 'refs/heads/main',
              definition: { id: 20, name: 'CD-App' },
              startTime: '2026-12-09T11:00:00Z',
              finishTime: '2026-12-09T11:03:00Z'
            }
          ]
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/_apis/release/releases?')) {
        return new Response(JSON.stringify({
          value: [{
            id: 500,
            name: 'Release-500',
            releaseDefinition: { name: 'Prod Release' },
            artifacts: [{ definitionReference: { definition: { id: '20', name: 'CD-App' }, version: { id: '102', name: '20261210.2' } } }],
            environments: [{ id: 1, name: 'Prod', status: 16 }] // Rejected/Failed on main!
          }]
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/_apis/release/releases/500?')) {
        return new Response(JSON.stringify({
          id: 500,
          name: 'Release-500',
          environments: [{ id: 1, name: 'Prod', status: 16, deploySteps: [{ status: 4 }, { status: 16 }] }]
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/_apis/release/deployments?')) {
        return new Response(JSON.stringify({ value: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/_apis/distributedtask/environments')) {
        return new Response(JSON.stringify({ value: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/timeline')) {
        return new Response(JSON.stringify({ records: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response(JSON.stringify({ value: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
    };

    try {
      await window.PipelineModule.fetch('test-org', 'ProjA', '', '50', 'all');
      const runs = window.PipelineModule.allProcessedRuns;
      const ciOnly = runs.find(r => r.id === 101);
      const cdFailed = runs.find(r => r.id === 102);

      T.assertEqual(ciOnly.overallCicdState, 'build_only', 'Standalone CI build must NOT be labeled deployed');
      T.assertEqual(ciOnly.deployFinishTime, '—', 'Standalone CI build must not claim deployment finish time');
      T.assertEqual(cdFailed.overallCicdState, 'deploy_failed', 'Failed Prod release on main must stay deploy_failed, never overwritten by branch name');
      T.assertEqual(cdFailed.environments[0].status, 'failed', 'Latest failed deployStep must override earlier succeeded step');
    } finally {
      window.fetch = origFetch;
      window.AzdoSecurity.AuthManager.clearSession('test_cleanup');
    }
  });

  T.test('Phase 2.2: Release step status 8 (Canceled) is never treated as Succeeded', () => {
    const status = window.PipelineModule.normalizeReleaseEnvStatus({
      id: 1,
      name: 'QA',
      status: 8,
      deploySteps: [{ status: 8 }]
    }, 99, []);
    T.assertEqual(status, 'canceled', 'Release EnvironmentStatus 8 must normalize to canceled');
  });

  T.test('Phase 2.3: PipelineModule retrieves genuine build logs and timeline without fabricated output', async () => {
    window.AzdoSecurity.AuthManager.setSession({ org: 'test-org', token: 'pat-123', authType: 'pat' });
    const origFetch = window.fetch;
    window.fetch = async (url) => {
      if (url.includes('/timeline')) {
        return new Response(JSON.stringify({
          records: [
            { type: 'Stage', name: 'BuildStage', result: 'succeeded', startTime: '2026-12-09T10:00:00Z', finishTime: '2026-12-09T10:01:30Z' }
          ]
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/artifacts')) {
        return new Response(JSON.stringify({ value: [{ name: 'drop', resource: { type: 'PipelineArtifact' } }] }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/logs/7?')) {
        return new Response('2026-12-09T10:00:05Z REAL_API_LOG_LINE Bearer eyJabc.def.ghi', { status: 200, headers: { 'content-type': 'text/plain' } });
      }
      if (url.includes('/logs?')) {
        return new Response(JSON.stringify({ value: [{ id: 7 }] }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response(JSON.stringify({ value: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
    };

    try {
      const fakeRun = {
        id: 202, name: 'BuildApp', buildNumber: '202.1', buildResult: 'succeeded',
        overallCicdState: 'build_only', overallStatusLabel: 'Build Succeeded (No Deployment)',
        branch: 'main', author: 'Dev', authorEmail: '', agentPool: 'Azure Pipelines',
        sourceVersion: 'deadbeef', buildFinishTime: 'Today', deployFinishTime: '—',
        startTime: 'Today', hasRelease: false, environments: [], rawObject: { id: 202 }
      };
      window.PipelineModule.currentOrg = 'test-org';
      window.PipelineModule.currentProject = 'ProjA';
      await window.PipelineModule.fetchGenuineBuildTelemetry(fakeRun);

      const stagesHtml = window.PipelineModule.renderRunStagesHtml(fakeRun);
      const logsHtml = window.PipelineModule.renderRunLogsHtml(fakeRun);

      T.assert(stagesHtml.includes('BuildStage') && stagesHtml.includes('1m 30s'), 'Timeline stage duration must come from real timeline');
      T.assert(!stagesHtml.includes('0m 14s'), 'Must not contain fabricated 0m 14s Checkout duration');
      T.assert(logsHtml.includes('REAL_API_LOG_LINE'), 'Logs must contain real retrieved log lines');
      T.assert(!logsHtml.includes('eyJabc.def.ghi'), 'Secrets in retrieved logs must be redacted');
    } finally {
      window.fetch = origFetch;
      window.AzdoSecurity.AuthManager.clearSession('test_cleanup');
    }
  });

  T.test('Phase 2.4: Sprint Burndown uses authentic revisions, leaves future null, and reports missing sprint data', () => {
    const missing = window.DashboardModule.computeSprintBurndownSeries({
      startDate: '2026-12-01T00:00:00Z',
      finishDate: '2026-12-14T00:00:00Z',
      itemsWithRevisions: []
    });
    T.assertEqual(missing.available, false, 'Empty sprint items must report unavailable');

    const res = window.DashboardModule.computeSprintBurndownSeries({
      startDate: '2026-12-01T00:00:00Z',
      finishDate: '2026-12-04T00:00:00Z',
      today: new Date('2026-12-02T12:00:00Z'),
      itemsWithRevisions: [
        {
          id: 1,
          revisions: [
            { fields: { 'System.ChangedDate': '2026-12-01T09:00:00Z', 'System.State': 'Active', 'Microsoft.VSTS.Scheduling.RemainingWork': 10 } },
            { fields: { 'System.ChangedDate': '2026-12-02T10:00:00Z', 'System.State': 'Active', 'Microsoft.VSTS.Scheduling.RemainingWork': 4 } }
          ]
        }
      ]
    });
    T.assertEqual(res.available, true, 'Authentic revisions should produce burndown');
    T.assertEqual(res.actualSeries[0], 10, 'Day 1 actual remaining work');
    T.assertEqual(res.actualSeries[1], 4, 'Day 2 actual remaining work');
    T.assertEqual(res.actualSeries[2], null, 'Future Day 3 must remain null');
    T.assertEqual(res.actualSeries[3], null, 'Future Day 4 must remain null');
  });

  T.test('Phase 2.5: Cumulative Flow Diagram uses actual work item state transitions without interpolation', () => {
    const emptyCfd = window.DashboardModule.computeCumulativeFlowSeries({ daysCount: 3, itemsWithRevisions: [] });
    T.assertEqual(emptyCfd.available, false, 'Empty revisions must report unavailable');

    const cfd = window.DashboardModule.computeCumulativeFlowSeries({
      daysCount: 3,
      today: new Date('2026-12-03T12:00:00Z'),
      itemsWithRevisions: [
        {
          id: 1,
          revisions: [
            { fields: { 'System.ChangedDate': '2026-12-01T08:00:00Z', 'System.State': 'New' } },
            { fields: { 'System.ChangedDate': '2026-12-02T08:00:00Z', 'System.State': 'Active' } },
            { fields: { 'System.ChangedDate': '2026-12-03T08:00:00Z', 'System.State': 'Closed' } }
          ]
        }
      ]
    });
    T.assertEqual(cfd.available, true, 'CFD should be computed from real revisions');
    T.assertDeepEqual(cfd.series.new, [1, 0, 0], 'Item transitions from New on day 1');
    T.assertDeepEqual(cfd.series.active, [0, 1, 0], 'Item transitions to Active on day 2');
    T.assertDeepEqual(cfd.series.closed, [0, 0, 1], 'Item transitions to Closed on day 3');
  });

  T.test('Phase 2.6: DashboardModule separates main CI failures from failed deployments and avoids 100% pass rate when unevaluated', async () => {
    window.AzdoSecurity.AuthManager.setSession({ org: 'test-org', token: 'pat-123', authType: 'pat' });
    window.DashboardModule.currentOrg = 'test-org';
    window.DashboardModule.currentProject = 'ProjA';
    window.DashboardModule.currentTimeRange = '7d';

    const origFetch = window.fetch;
    const nowIso = new Date().toISOString();
    window.fetch = async (url) => {
      if (url.includes('/_apis/build/builds?')) {
        return new Response(JSON.stringify({
          value: [
            { id: 1, status: 'inProgress', result: '', sourceBranch: 'refs/heads/main', queueTime: nowIso }
          ]
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/_apis/build/definitions')) {
        return new Response(JSON.stringify({ count: 3, value: [{}, {}, {}] }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response(JSON.stringify({ value: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
    };

    try {
      const alerts = { p1BugsCount: 0, offlineAgentsCount: 0, failedMainDeployments: 0 };
      await window.DashboardModule.loadPipelinesOverview('ProjA', alerts);
      T.assertEqual(alerts.failedMainDeployments, 0, 'In-progress or failed CI builds must not count as failed deployments');
      T.assertEqual(document.getElementById('dashKpiPipelinePassRate').textContent, '—', 'Unevaluated runs must not display 100% pass rate');
      T.assertEqual(document.getElementById('dashValTotalPipelines').textContent, '3', 'Pipeline definition count must come from definitions API');
    } finally {
      window.fetch = origFetch;
      window.AzdoSecurity.AuthManager.clearSession('test_cleanup');
    }
  });

  T.test('Phase 2.7: DashboardModule WIQL fallback, iteration path fallback, and empty-state notice handle live Edge cases', async () => {
    window.AzdoSecurity.AuthManager.setSession({ org: 'test-org', token: 'pat-wi', authType: 'pat' });
    window.AzdoEnterpriseClient?.invalidateCache();
    window.DashboardModule.currentOrg = 'test-org';
    window.DashboardModule.currentProject = 'ProjWI';
    window.DashboardModule.currentTimeRange = '7d';

    const origFetch = window.fetch;
    const nowIso = new Date().toISOString();
    const yesterdayIso = new Date(Date.now() - 24 * 3600000).toISOString();
    const weekAgoIso = new Date(Date.now() - 5 * 24 * 3600000).toISOString();
    const tomorrowIso = new Date(Date.now() + 2 * 24 * 3600000).toISOString();

    window.fetch = async (url, opts) => {
      if (url.includes('/_apis/wit/wiql?')) {
        const body = JSON.parse(opts?.body || '{}');
        if (String(body.query || '').includes('@today - 180')) {
          return new Response('Too many items', { status: 400, headers: { 'content-type': 'text/plain' } });
        }
        return new Response(JSON.stringify({ workItems: [{ id: 101 }, { id: 102 }] }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/_apis/wit/workitems?ids=')) {
        return new Response(JSON.stringify({
          value: [
            {
              id: 101,
              fields: {
                'System.State': 'Active',
                'System.WorkItemType': 'User Story',
                'System.ChangedDate': yesterdayIso,
                'System.CreatedDate': weekAgoIso,
                'System.IterationPath': 'ProjWI\\Sprint 42',
                'Microsoft.VSTS.Scheduling.StoryPoints': 5
              }
            },
            {
              id: 102,
              fields: {
                'System.State': 'Closed',
                'System.WorkItemType': 'Bug',
                'System.ChangedDate': nowIso,
                'System.CreatedDate': weekAgoIso,
                'System.IterationPath': 'ProjWI\\Sprint 42',
                'Microsoft.VSTS.Scheduling.StoryPoints': 3
              }
            }
          ]
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('teamsettings/iterations?$timeframe=current')) {
        return new Response(JSON.stringify({
          value: [{
            id: 'iter-42',
            name: 'Sprint 42',
            path: 'ProjWI\\Sprint 42',
            attributes: { startDate: weekAgoIso, finishDate: tomorrowIso }
          }]
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/workitems?api-version=7.1-preview.1')) {
        return new Response(JSON.stringify({ workItemRelations: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/revisions?')) {
        return new Response(JSON.stringify({
          value: [
            { fields: { 'System.State': 'Active', 'System.ChangedDate': weekAgoIso, 'Microsoft.VSTS.Scheduling.StoryPoints': 5 } }
          ]
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response(JSON.stringify({ value: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
    };

    try {
      const alerts = { p1BugsCount: 0, offlineAgentsCount: 0, failedMainDeployments: 0 };
      await window.DashboardModule.loadWorkItemsOverview('ProjWI', alerts);
      T.assertEqual(window.DashboardModule.lastWorkItemDist.totalScope, 2, 'Fallback WIQL loaded 2 work items');
      T.assertEqual(window.DashboardModule.lastBurndownData.available, true, 'IterationPath WIQL fallback populated Sprint Burndown');
      T.assertEqual(window.DashboardModule.lastCfdData.available, true, 'CFD populated from revisions API v7.1');
      T.assert(document.getElementById('azDashWorkItemDistNotice').classList.contains('hidden'), 'Work Item notice stays hidden when items exist');

      window.DashboardModule.renderWorkItemDistribution({ newCount: 0, activeCount: 0, testingCount: 0, closedCount: 0, totalScope: 0, unavailable: false });
      T.assert(!document.getElementById('azDashWorkItemDistNotice').classList.contains('hidden'), 'Empty Boards notice displays cleanly when 0 work items exist');
    } finally {
      window.fetch = origFetch;
      window.AzdoEnterpriseClient?.invalidateCache();
      window.AzdoSecurity.AuthManager.clearSession('test_cleanup');
    }
  });

  T.test('Phase 2.8: PipelineModule recognizes Azure DevOps "succeeded" strings across releases, YAML environments, and stages with accurate names', async () => {
    window.AzdoSecurity.AuthManager.setSession({ org: 'test-org', token: 'pat-pipe', authType: 'pat' });
    const origFetch = window.fetch;
    window.fetch = async (url) => {
      if (url.includes('/_apis/build/builds?')) {
        return new Response(JSON.stringify({
          value: [
            {
              id: 301,
              buildNumber: '301.1',
              result: 'succeeded',
              status: 'completed',
              sourceBranch: 'refs/heads/main',
              definition: { id: 31, name: 'ABS-Dev-HA-UI-Automation' },
              startTime: '2026-12-09T10:00:00Z',
              finishTime: '2026-12-09T10:02:00Z'
            },
            {
              id: 302,
              buildNumber: '302.1',
              result: 'succeeded',
              status: 'completed',
              sourceBranch: 'refs/heads/main',
              definition: { id: 32, name: 'Pricing-Service-CI' },
              startTime: '2026-12-09T11:00:00Z',
              finishTime: '2026-12-09T11:02:00Z'
            },
            {
              id: 303,
              buildNumber: '303.1',
              result: 'succeeded',
              status: 'completed',
              sourceBranch: 'refs/heads/main',
              definition: { id: 33, name: 'SQL-DACPAC-CI' },
              startTime: '2026-12-09T12:00:00Z',
              finishTime: '2026-12-09T12:02:00Z'
            }
          ]
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/_apis/release/releases?')) {
        return new Response(JSON.stringify({
          value: [{
            id: 190,
            name: 'Release-190',
            releaseDefinition: { name: 'DACPAC Release' },
            artifacts: [{ definitionReference: { definition: { id: '33', name: 'SQL-DACPAC-CI' }, version: { id: '303', name: '303.1' } } }],
            environments: [{ id: 1, name: 'Deployment-DACPAC', status: 'succeeded', deploySteps: [{ status: 'succeeded' }] }]
          }]
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/_apis/release/releases/190?')) {
        return new Response(JSON.stringify({
          id: 190,
          name: 'Release-190',
          releaseDefinition: { name: 'DACPAC Release' },
          environments: [{ id: 1, name: 'Deployment-DACPAC', status: 'succeeded', deploySteps: [{ status: 'succeeded' }] }]
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/_apis/distributedtask/environments?')) {
        return new Response(JSON.stringify({ value: [{ id: 88, name: 'Development' }] }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/environmentdeploymentrecords?')) {
        return new Response(JSON.stringify({
          value: [{ envId: 88, owner: { id: 301 }, result: 'succeeded', finishTime: '2026-12-09T10:05:00Z' }]
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/builds/302/timeline')) {
        return new Response(JSON.stringify({
          records: [{ id: 's1', type: 'Stage', name: 'Deploy to QA', result: 'succeeded', finishTime: '2026-12-09T11:05:00Z' }]
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response(JSON.stringify({ value: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
    };

    try {
      await window.PipelineModule.fetch('test-org', 'ProjP', '', '50', 'all');
      const runs = window.PipelineModule.allProcessedRuns;
      const yamlEnvRun = runs.find(r => r.id === 301);
      const yamlStageRun = runs.find(r => r.id === 302);
      const classicRelRun = runs.find(r => r.id === 303);

      T.assertEqual(yamlEnvRun.releaseName, 'ABS-Dev-HA-UI-Automation', 'YAML env run displays exact pipeline name');
      T.assertEqual(yamlEnvRun.environments[0].status, 'succeeded', 'YAML env "succeeded" string normalizes to succeeded');
      T.assertEqual(yamlEnvRun.overallCicdState, 'deployed');

      T.assertEqual(yamlStageRun.releaseName, 'Pricing-Service-CI', 'YAML stage run displays exact pipeline name');
      T.assertEqual(yamlStageRun.environments[0].status, 'succeeded', 'YAML stage "succeeded" string normalizes to succeeded');

      T.assertEqual(classicRelRun.releaseName, 'DACPAC Release (Release-190)', 'Classic release shows release definition name + release name');
      T.assertEqual(classicRelRun.environments[0].status, 'succeeded', 'Classic release "succeeded" string normalizes to succeeded');
      T.assert(window.PipelineModule.getReleasePills(classicRelRun).includes('&#10003;'), 'Succeeded env pill shows checkmark, not "-"');
    } finally {
      window.fetch = origFetch;
      window.AzdoSecurity.AuthManager.clearSession('test_cleanup');
    }
  });

  T.test('Phase 2.9: Deployment finish time never predates build finish time for multi-stage or single-stage YAML pipelines', async () => {
    window.AzdoSecurity.AuthManager.setSession({ org: 'test-org', token: 'pat-time', authType: 'pat' });
    const origFetch = window.fetch;
    window.fetch = async (url) => {
      if (url.includes('/_apis/build/builds?')) {
        return new Response(JSON.stringify({
          value: [
            {
              id: 401,
              buildNumber: '401.1',
              result: 'succeeded',
              status: 'completed',
              sourceBranch: 'refs/heads/main',
              definition: { id: 41, name: 'MultiStage-YAML' },
              startTime: '2026-12-10T10:00:00Z',
              finishTime: '2026-12-10T10:10:00Z'
            },
            {
              id: 402,
              buildNumber: '402.1',
              result: 'succeeded',
              status: 'completed',
              sourceBranch: 'refs/heads/main',
              definition: { id: 42, name: 'SingleStage-YAML' },
              startTime: '2026-12-10T10:00:00Z',
              finishTime: '2026-12-10T10:03:45Z'
            }
          ]
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/_apis/distributedtask/environments?')) {
        return new Response(JSON.stringify({ value: [{ id: 90, name: 'Development' }] }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/environmentdeploymentrecords?')) {
        return new Response(JSON.stringify({
          value: [
            { envId: 90, owner: { id: 401 }, result: 'succeeded', finishTime: '2026-12-10T10:09:30Z' },
            { envId: 90, owner: { id: 402 }, result: 'succeeded', finishTime: '2026-12-10T10:03:35Z' }
          ]
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/builds/401/timeline')) {
        return new Response(JSON.stringify({
          records: [
            { id: 's-build', type: 'Stage', name: 'Build & Test', result: 'succeeded', finishTime: '2026-12-10T10:05:00Z' },
            { id: 's-deploy', type: 'Stage', name: 'Deploy to Dev', result: 'succeeded', finishTime: '2026-12-10T10:09:30Z' }
          ]
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/builds/402/timeline')) {
        return new Response(JSON.stringify({
          records: [
            { id: 's-only', type: 'Stage', name: 'Deploy Stage', result: 'succeeded', finishTime: '2026-12-10T10:03:35Z' }
          ]
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response(JSON.stringify({ value: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
    };

    try {
      await window.PipelineModule.fetch('test-org', 'ProjTime', '', '50', 'all');
      const runs = window.PipelineModule.allProcessedRuns;
      const multi = runs.find(r => r.id === 401);
      const single = runs.find(r => r.id === 402);

      T.assertEqual(multi.buildFinishTime, new Date('2026-12-10T10:05:00Z').toLocaleString(), 'Multi-stage YAML uses authentic Build stage finish time');
      T.assertEqual(multi.deployFinishTime, new Date('2026-12-10T10:09:30Z').toLocaleString(), 'Multi-stage YAML deploy time is later than build stage time');
      T.assert(new Date(multi.deployFinishTime) >= new Date(multi.buildFinishTime), 'Multi-stage deployFinishTime >= buildFinishTime');

      T.assertEqual(single.buildFinishTime, new Date('2026-12-10T10:03:45Z').toLocaleString());
      T.assertEqual(single.deployFinishTime, new Date('2026-12-10T10:03:45Z').toLocaleString(), 'Single-stage YAML deployment aligns with run finishTime instead of predating build');
    } finally {
      window.fetch = origFetch;
      window.AzdoSecurity.AuthManager.clearSession('test_cleanup');
    }
  });
})(window.TestRunner);
