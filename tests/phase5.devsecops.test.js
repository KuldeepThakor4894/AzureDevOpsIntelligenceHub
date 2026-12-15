(function (T) {
  'use strict';

  T.test('Phase 5.1: DevSecOpsModule aggregates branch policies, endpoint risks, AdvSec alerts, Container & IaC findings', () => {
    const res = window.DevSecOpsModule.analyzeSecurityPosture({
      project: 'SecProj',
      repos: [
        { id: 'r1', name: 'App', defaultBranch: 'refs/heads/main', isDisabled: false }
      ],
      policyConfigs: [], // unprotected default branch
      endpoints: [
        { id: 'ep1', name: 'ProdARM', type: 'azurerm', authorization: { scheme: 'ServicePrincipal', parameters: {} }, data: { spnKeyExpirationDate: '2020-01-01T00:00:00Z' } }
      ],
      endpointPermissions: { ep1: { allPipelines: { authorized: true } } },
      advSecStatus: { available: true, reason: 'Connected' },
      advSecAlerts: [
        { alertId: 1, alertType: 'secret', severity: 'critical', state: 'active', title: 'Exposed PAT', repositoryName: 'App', firstSeenDate: '2026-12-01T00:00:00Z' },
        { alertId: 2, alertType: 'dependency', severity: 'high', state: 'fixed', title: 'Lodash CVE', repositoryName: 'App', firstSeenDate: '2026-12-01T00:00:00Z', fixedDate: '2026-12-02T00:00:00Z' },
        { alertId: 3, alertType: 'code', severity: 'medium', state: 'active', title: 'SQL Injection', repositoryName: 'App', firstSeenDate: '2026-12-02T00:00:00Z' }
      ],
      pipelineScanners: ['Trivy Container Scan', 'Checkov IaC Scan'],
      sarifFindings: [
        { buildId: 10, toolName: 'Trivy Container Scan', severity: 'high', message: 'CVE-2025-1234 in alpine base', location: 'Dockerfile', timestamp: '2026-12-03T00:00:00Z' },
        { buildId: 10, toolName: 'Checkov IaC Scan', severity: 'medium', message: 'CKV_AZURE_1 storage public access', location: 'main.bicep', timestamp: '2026-12-03T00:00:00Z' }
      ]
    });

    T.assertEqual(res.branchCompliancePct, 0, 'Unprotected default branch must yield 0% compliance');
    T.assert(res.bySeverity.critical >= 2, 'Expired endpoint + secret alert must count >=2 critical');
    T.assert(res.findings.some(f => f.domain === 'Container Vulnerability'), 'Trivy finding must classify as Container Vulnerability');
    T.assert(res.findings.some(f => f.domain === 'IaC Security'), 'Checkov finding must classify as IaC Security');
    T.assert(res.findings.some(f => f.domain === 'Secret Scanning'), 'Secret alert must classify as Secret Scanning');
    T.assert(res.findings.some(f => f.domain === 'Dependency Vulnerability'), 'Dependency alert must classify as Dependency Vulnerability');
    T.assert(res.findings.some(f => f.domain === 'SAST (Code Analysis)'), 'Code alert must classify as SAST');
    T.assert(res.remediationRatePct > 0, 'Fixed alert must produce non-zero remediation rate');
    T.assert(res.recommendations.some(r => r.evidence.includes('Exposed PAT') || r.evidence.includes('Expired credentials')), 'Recommendations must cite observed evidence');
  });

  T.test('Phase 5.2: DevSecOpsModule reports unavailable integrations cleanly without fabricating vulnerabilities', async () => {
    window.AzdoSecurity.AuthManager.setSession({ org: 'test-org', token: 'pat-123', authType: 'pat' });
    const origFetch = window.fetch;
    window.fetch = async (url) => {
      if (url.includes('/_apis/git/repositories')) {
        return new Response(JSON.stringify({ value: [{ id: 'r1', name: 'Core', defaultBranch: 'refs/heads/main' }] }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/_apis/policy/configurations')) {
        return new Response(JSON.stringify({
          value: [{ id: 1, isEnabled: true, isBlocking: true, type: { displayName: 'Minimum number of reviewers' }, settings: { scope: [{ repositoryId: 'r1', matchKind: 'DefaultBranch' }] } }]
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('advsec.dev.azure.com')) {
        return new Response('Forbidden', { status: 403 });
      }
      return new Response(JSON.stringify({ value: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
    };

    try {
      const summary = await window.DevSecOpsModule.fetch('test-org', 'ProjSec');
      T.assertEqual(summary.integrations.advancedSecurity.available, false, 'AdvSec 403 must report unavailable');
      T.assertEqual(summary.integrations.containerAndIac.available, false, 'No scanners detected must report unavailable');
      T.assertEqual(summary.totalFindings, 0, 'Must NEVER fabricate findings when compliant and AdvSec unauthorized');
      T.assertEqual(document.getElementById('secAdvSecBadge').textContent, 'AdvSec Unavailable', 'UI badge must show AdvSec Unavailable');
    } finally {
      window.fetch = origFetch;
      window.AzdoSecurity.AuthManager.clearSession('test_cleanup');
    }
  });
})(window.TestRunner);
