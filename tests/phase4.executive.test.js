(function (T) {
  'use strict';

  T.test('Phase 4.1: ExecutiveModule calculates DORA metrics, compliance, posture, and health using documented formulas', () => {
    const start = '2026-12-01T00:00:00Z';
    const end = '2026-12-11T00:00:00Z'; // 10 days

    const metrics = window.ExecutiveModule.computeProjectMetrics({
      project: 'ProjExec',
      periodDays: 10,
      startDate: start,
      endDate: end,
      builds: [
        { id: 1, result: 'succeeded', startTime: '2026-12-02T09:50:00Z', finishTime: '2026-12-02T10:00:00Z', queueTime: '2026-12-02T09:00:00Z' },
        { id: 2, result: 'failed', startTime: '2026-12-03T10:00:00Z', finishTime: '2026-12-03T10:20:00Z', queueTime: '2026-12-03T10:00:00Z' }
      ],
      deployments: [
        { releaseEnvironment: { id: 1, name: 'Prod' }, deploymentStatus: 16, completedOn: '2026-12-02T11:00:00Z' }, // fail
        { releaseEnvironment: { id: 1, name: 'Prod' }, deploymentStatus: 4, completedOn: '2026-12-02T13:00:00Z', release: { artifacts: [{ definitionReference: { version: { id: '1' } } }] } } // recover 2h later; build 1 queued 09:00 -> lead time 4h
      ],
      repos: [
        { id: 'r1', name: 'Api', defaultBranch: 'refs/heads/main', isDisabled: false },
        { id: 'r2', name: 'Web', defaultBranch: 'refs/heads/main', isDisabled: false }
      ],
      policyConfigs: [
        { id: 10, isEnabled: true, isBlocking: true, settings: { scope: [{ repositoryId: 'r1', matchKind: 'DefaultBranch' }] } }
      ],
      endpoints: [
        { id: 'e1', isReady: true, isDisabled: false, authorization: { scheme: 'WorkloadIdentityFederation' }, data: {} },
        { id: 'e2', isReady: true, isDisabled: false, authorization: { scheme: 'ServicePrincipal' }, data: {} }
      ],
      endpointPermissions: {
        e1: { allPipelines: { authorized: false } },
        e2: { allPipelines: { authorized: true } } // risky unrestricted
      },
      workItems: [
        { id: 10, fields: { 'System.State': 'Closed', 'Microsoft.VSTS.Common.ClosedDate': '2026-12-04T12:00:00Z' } }
      ]
    });

    T.assertEqual(metrics.deployFreqPerDay, 0.1, '1 succeeded deploy / 10 days = 0.1/day');
    T.assertEqual(metrics.cfrPct, 50, '1 failed / 2 total deployments = 50% CFR');
    T.assertEqual(metrics.mttrHours, 2, '11:00 fail -> 13:00 recovery = 2h MTTR');
    T.assertEqual(metrics.medianLeadTimeHours, 4, 'Build queued 09:00 -> deployed 13:00 = 4h lead time');
    T.assertEqual(metrics.pipelineSuccessRatePct, 50, '1 succeeded / 2 evaluated builds = 50%');
    T.assertEqual(metrics.avgBuildDurationMin, 15, 'Average of 10m and 20m = 15m');
    T.assertEqual(metrics.policyCompliancePct, 50, '1 of 2 repos has blocking default policy = 50%');
    T.assertEqual(metrics.scPosturePct, 50, '1 of 2 endpoints is restricted/OIDC = 50%');
    T.assertEqual(metrics.completedWiCount, 1, '1 closed work item in period');
    T.assertEqual(metrics.healthScore, 50, 'Mean of [50, 50, 50, 50] = 50%');
  });

  T.test('Phase 4.2: ExecutiveModule marks unavailable/insufficient metrics cleanly and aggregates org scope', () => {
    const emptyProj = window.ExecutiveModule.computeProjectMetrics({
      project: 'EmptyProj',
      periodDays: 30
    });
    T.assertEqual(emptyProj.deployFreqPerDay, null, '0 deployments must yield null deployFreq');
    T.assertEqual(emptyProj.cfrPct, null, '0 deployments must yield null CFR');
    T.assertEqual(emptyProj.pipelineSuccessRatePct, null, '0 builds must yield null pass rate');
    T.assertEqual(emptyProj.healthScore, null, '0 dimensions must yield null healthScore');

    const agg = window.ExecutiveModule.aggregateOrganizationMetrics([
      { ...emptyProj, project: 'P1', totalRepos: 2, compliantRepos: 2, policyCompliancePct: 100, totalEndpoints: 0, completedWiCount: 5 },
      { ...emptyProj, project: 'P2', totalRepos: 2, compliantRepos: 0, policyCompliancePct: 0, totalEndpoints: 0, completedWiCount: 3 }
    ]);
    T.assertEqual(agg.policyCompliancePct, 50, 'Org aggregation must combine 2/4 compliant repos = 50%');
    T.assertEqual(agg.completedWiCount, 8, 'Org completed work items sum = 8');
  });

  T.test('Phase 4.3: Offline OpenXML .xlsx generator produces valid PKZIP workbook and sanitizes formulas', async () => {
    const blob = window.AzdoExport.createXlsxBlob([
      { name: 'KPIs', headers: ['Project', 'Note'], rows: [['ProjA', '=CMD|calc']] }
    ]);
    T.assert(blob.size > 200, 'XLSX blob must have non-trivial size');
    const buf = new Uint8Array(await blob.arrayBuffer());
    T.assertEqual(buf[0], 0x50, 'ZIP signature byte P');
    T.assertEqual(buf[1], 0x4B, 'ZIP signature byte K');
    const text = new TextDecoder().decode(buf);
    T.assert(text.includes('&apos;=CMD|calc'), 'XLSX inline string must sanitize formula injection and XML-escape apostrophe');
  });
})(window.TestRunner);
