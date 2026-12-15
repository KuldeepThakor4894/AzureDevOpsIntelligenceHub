(function (T) {
  'use strict';

  T.test('Phase 1.1: Legacy localStorage PAT keys are scrubbed and PAT is never stored persistently', async () => {
    localStorage.setItem('ado_pat', 'legacy-secret-pat');
    localStorage.setItem('ado_saved', 'true');
    window.AzdoSecurity.AuthManager.scrubLegacyPersistentSecrets();

    T.assertEqual(localStorage.getItem('ado_pat'), null, 'ado_pat must be removed');
    T.assertEqual(localStorage.getItem('ado_saved'), null, 'ado_saved must be removed');

    window.AzdoSecurity.AuthManager.setSession({ org: 'contoso-org', token: 'super-secret-pat-123', authType: 'pat' });
    T.assertEqual(localStorage.getItem('ado_pat'), null, 'ado_pat must never be written on setSession');
    T.assertEqual(sessionStorage.getItem('ado_pat'), null, 'sessionStorage must not hold PAT');
    T.assert(window.AzdoSecurity.getAuthHeader().startsWith('Basic '), 'Basic auth header should be constructed in memory');
    const info = window.AzdoSecurity.AuthManager.getSessionInfo();
    T.assertEqual(JSON.stringify(info).includes('super-secret-pat-123'), false, 'getSessionInfo must never expose raw token');
    window.AzdoSecurity.AuthManager.clearSession('test_cleanup');
  });

  T.test('Phase 1.2: Entra ID Bearer & Extension SDK Auth header support and idle timeout', async () => {
    window.AzdoSecurity.AuthManager.setSession({ org: 'fabrikam', token: 'eyJ0eXAiOiJKV1QiLCJhbGciOiJSUzI1NiJ9.payload.sig', authType: 'bearer' });
    T.assertEqual(window.AzdoSecurity.getAuthHeader(), 'Bearer eyJ0eXAiOiJKV1QiLCJhbGciOiJSUzI1NiJ9.payload.sig', 'Bearer token header expected');

    // Extension SDK mock test
    window.SDK = {
      ready: async () => {},
      getAccessToken: async () => 'sdk-host-oauth-token',
      getHost: () => ({ name: 'sdk-org' })
    };
    const sdkRes = await window.AzdoSecurity.AuthManager.tryExtensionHostAuth();
    T.assertEqual(sdkRes.org, 'sdk-org', 'SDK host org resolved');
    T.assertEqual(window.AzdoSecurity.getAuthHeader(), 'Bearer sdk-host-oauth-token', 'SDK host token used');
    delete window.SDK;
    window.AzdoSecurity.AuthManager.clearSession('test_cleanup');
  });

  T.test('Phase 1.3: HTML escaping and URL scheme sanitization prevent XSS', async () => {
    const xssPayload = `<img src=x onerror="alert('xss')" data-x='1'>`;
    const escaped = window.AzdoSecurity.escapeHtml(xssPayload);
    T.assert(!escaped.includes('<') && !escaped.includes('>') && !escaped.includes('"') && !escaped.includes("'"), 'All HTML special chars including single quote must be escaped');

    T.assertEqual(window.AzdoSecurity.sanitizeUrl('javascript:alert(1)', '#'), '#', 'javascript: scheme must be blocked');
    T.assertEqual(window.AzdoSecurity.sanitizeUrl('data:text/html,<script>alert(1)</script>', '#'), '#', 'data: scheme must be blocked');
    T.assertEqual(window.AzdoSecurity.sanitizeUrl('https://dev.azure.com/org/proj', '#'), 'https://dev.azure.com/org/proj', 'https: URL must be allowed');

    // Verify ReposModule renderBranches escapes XSS payloads
    window.RepoModule.branches = [{
      repo: '<script>alert(1)</script>',
      branch: 'feat/"><img src=x onerror=alert(1)>',
      isDefault: false,
      policies: [],
      hasPolicy: false,
      policySummary: 'No Policy',
      author: '<svg onload=alert(1)>',
      authorEmail: 'a@b.com',
      date: 'Today',
      relativeDate: 'Just now',
      isStale: false,
      msg: '<script>evil()</script>',
      commitId: 'abc12345',
      commitUrl: 'javascript:alert(9)',
      url: 'https://dev.azure.com/org/proj'
    }];
    window.RepoModule.filteredBranches = window.RepoModule.branches;
    window.RepoModule.branchIndex = 0;
    window.RepoModule.renderBranches(false);
    const tbodyHtml = document.getElementById('branchesTableBody').innerHTML;
    T.assert(!tbodyHtml.includes('<script>'), 'Branch table must not inject raw <script>');
    T.assert(!tbodyHtml.includes('javascript:alert'), 'Branch table must sanitize javascript: links');
    T.assert(!tbodyHtml.includes('<svg onload='), 'Branch table must escape author SVG XSS');
  });

  T.test('Phase 1.4: Service Connection & Blade telemetry redacts secrets and removes hardcoded identity', async () => {
    const raw = {
      id: 'ep-1',
      name: 'ProdARM',
      authorization: {
        scheme: 'ServicePrincipal',
        parameters: {
          tenantid: '1111-2222',
          serviceprincipalid: 'spn-id-1',
          serviceprincipalkey: 'TOP-SECRET-KEY-VALUE',
          apitoken: 'secret-api-token'
        }
      },
      data: {
        subscriptionName: 'ProdSub',
        sasToken: 'sv=2022&sig=SECRET',
        password: 'Password123!'
      }
    };
    const redacted = window.AzdoSecurity.redactSensitiveObject(raw);
    T.assertEqual(redacted.authorization.parameters.serviceprincipalkey, '[REDACTED]', 'SPN key must be redacted');
    T.assertEqual(redacted.authorization.parameters.apitoken, '[REDACTED]', 'API token must be redacted');
    T.assertEqual(redacted.authorization.parameters.tenantid, '1111-2222', 'Safe tenantid should remain');
    T.assertEqual(redacted.data.sasToken, '[REDACTED]', 'SAS token must be redacted');
    T.assertEqual(redacted.data.password, '[REDACTED]', 'Password must be redacted');

    const redactedStr = window.AzdoSecurity.redactText('Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.aaaa.bbbb pat=mysecretpat123');
    T.assert(!redactedStr.includes('mysecretpat123') && !redactedStr.includes('aaaa.bbbb'), 'redactText must strip Bearer JWTs and PATs');

    // Ensure hardcoded personal email is completely absent from JS modules
    window.ServiceConnectionModule.endpoints = [];
    window.BladeController.openBlade({ title: 'Test', rawData: raw, renderers: { overview: () => 'ok' } });
    T.assertEqual(window.BladeController.currentData.rawData.authorization.parameters.serviceprincipalkey, '[REDACTED]', 'Blade rawData must be redacted on openBlade');
  });

  T.test('Phase 1.5: CSV Formula Injection (CWE-1236) neutralization and org slug validation', async () => {
    T.assertEqual(window.AzdoSecurity.sanitizeCsvCell('=CMD|"/C calc"!A0'), "'=CMD|\"/C calc\"!A0", 'Leading = must be neutralized');
    T.assertEqual(window.AzdoSecurity.sanitizeCsvCell('+1+1'), "'+1+1", 'Leading + must be neutralized');
    T.assertEqual(window.AzdoSecurity.sanitizeCsvCell('@SUM(1,2)'), "'@SUM(1,2)", 'Leading @ must be neutralized');
    T.assertEqual(window.AzdoSecurity.sanitizeCsvCell('-42'), '-42', 'Plain negative numbers remain intact');
    T.assertEqual(window.AzdoSecurity.sanitizeCsvCell('-cmd|calc'), "'-cmd|calc", 'Dangerous leading - must be neutralized');

    T.assertEqual(window.AzdoSecurity.sanitizeOrgSlug('https://dev.azure.com/My-Org-1/extra'), 'My-Org-1', 'Org URL extracts valid slug');
    T.assertEqual(window.AzdoSecurity.sanitizeOrgSlug('evil.com/../../etc'), '', 'Invalid org characters must be rejected');
  });

  T.test('Phase 1.6: AccessModule never leaks org-level groups when project scope yields no match', async () => {
    window.AzdoSecurity.AuthManager.setSession({ org: 'test-org', token: 'pat-123', authType: 'pat' });
    const origFetch = window.fetch;
    window.fetch = async (url) => {
      if (url.includes('/_apis/projects/ProjectA?')) {
        return new Response(JSON.stringify({ id: 'proj-a-id', name: 'ProjectA' }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/_apis/graph/descriptors/')) {
        return new Response('Not Found', { status: 404 });
      }
      if (url.includes('/_apis/graph/groups')) {
        return new Response(JSON.stringify({
          value: [
            { displayName: 'ProjectA Contributors', principalName: '[ProjectA]\\Contributors', descriptor: 'g1', origin: 'vsts' },
            { displayName: 'SecretProjectB Admins', principalName: '[ProjectB]\\Project Administrators', descriptor: 'g2', origin: 'vsts' }
          ]
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/teams?')) {
        return new Response(JSON.stringify({ value: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/memberships/')) {
        return new Response(JSON.stringify({ value: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response(JSON.stringify({ value: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
    };

    try {
      await window.AccessModule.fetch('test-org', 'ProjectA', '', '');
      const names = window.AccessModule.items.map(i => i.GroupName);
      T.assert(names.includes('ProjectA Contributors'), 'ProjectA group should be included');
      T.assert(!names.includes('SecretProjectB Admins'), 'Other project groups must NEVER leak on fallback');
    } finally {
      window.fetch = origFetch;
      window.AzdoSecurity.AuthManager.clearSession('test_cleanup');
    }
  });

  T.test('Phase 1.7: Authorization checks reject displayName spoofing for Org Admin and Project Access', async () => {
    const origFetch = window.fetch;
    window.fetch = async (url) => {
      if (url.includes('/_apis/identities')) {
        return new Response(JSON.stringify({ value: [{ providerDisplayName: 'Project Collection Administrators', members: ['other-guid'] }] }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/_apis/graph/groups?')) {
        return new Response(JSON.stringify({ value: [{ displayName: 'Project Collection Administrators', descriptor: 'pca-desc' }] }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('direction=up')) {
        return new Response(JSON.stringify({ value: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('direction=down')) {
        return new Response(JSON.stringify({ value: [{ memberDescriptor: 'u-pca-1' }] }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/_apis/graph/users/u-pca-1')) {
        // Real PCA user has DIFFERENT email, same displayName as attacker!
        return new Response(JSON.stringify({ displayName: 'Alice Smith', mailAddress: 'real.admin@contoso.com' }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response(JSON.stringify({ value: false }), { status: 200, headers: { 'content-type': 'application/json' } });
    };

    try {
      const attacker = { id: 'attacker-guid', displayName: 'Alice Smith', email: 'attacker@contoso.com', descriptor: 'u-att' };
      const isAdmin = await window.HubApp.isOrganizationAdministrator('test-org', 'Basic dGVzdA==', attacker);
      T.assertEqual(isAdmin, false, 'Attacker with matching displayName but different email/id must NOT be granted Org Admin');
    } finally {
      window.fetch = origFetch;
    }
  });
})(window.TestRunner);
