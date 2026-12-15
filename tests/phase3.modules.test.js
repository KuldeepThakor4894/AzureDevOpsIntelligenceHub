(function (T) {
  'use strict';

  T.test('Phase 3.1: RepoModule matches DefaultBranch policies, updates repo dropdowns, and paginates PRs', () => {
    const policies = [{
      id: 77,
      isEnabled: true,
      isBlocking: true,
      type: { displayName: 'Minimum number of reviewers' },
      settings: { scope: [{ repositoryId: 'repo-1', matchKind: 'DefaultBranch' }] }
    }];
    const matched = window.RepoModule.getMatchingPoliciesForBranch('repo-1', 'develop', policies, 'refs/heads/develop');
    T.assertEqual(matched.length, 1, 'DefaultBranch policy must match repository defaultBranch');

    // Dropdown sync across project switch
    window.RepoModule.cachedRepos = [{ id: 'r1', name: 'OldRepo' }];
    window.RepoModule.syncProjectDropdowns('Proj1');
    window.RepoModule.cachedRepos = [{ id: 'r2', name: 'NewRepo' }];
    window.RepoModule.syncProjectDropdowns('Proj2');
    const opts = Array.from(document.getElementById('repoModRepoSelect').options).map(o => o.value);
    T.assert(opts.includes('NewRepo') && !opts.includes('OldRepo'), 'Switching projects must refresh repo dropdowns');

    // PR pagination & filtered blade indexing
    window.RepoModule.pageSize = 2;
    window.RepoModule.prs = [
      { prId: 1, title: '#1: A', rawTitle: 'A', repo: 'R', source: 'f1', target: 'main', creator: 'U', creatorEmail: '', reviewers: 'None', status: 'active', createdDate: '1d', lastUpdated: '1d', completionDate: '—', url: 'https://dev.azure.com/o/p/_git/R/pullrequest/1' },
      { prId: 2, title: '#2: TargetPR', rawTitle: 'TargetPR', repo: 'R', source: 'f2', target: 'main', creator: 'U', creatorEmail: '', reviewers: 'None', status: 'completed', createdDate: '1d', lastUpdated: '1d', completionDate: '1d', url: 'https://dev.azure.com/o/p/_git/R/pullrequest/2' },
      { prId: 3, title: '#3: C', rawTitle: 'C', repo: 'R', source: 'f3', target: 'main', creator: 'U', creatorEmail: '', reviewers: 'None', status: 'active', createdDate: '1d', lastUpdated: '1d', completionDate: '—', url: 'https://dev.azure.com/o/p/_git/R/pullrequest/3' }
    ];
    window.RepoModule.prStatusFilterVal = 'all';
    window.RepoModule.prSearchTerm = '';
    window.RepoModule.filterAndRenderPrs();
    T.assertEqual(document.querySelectorAll('#repoPrsTableBody tr').length, 2, 'PR table must paginate to pageSize=2');
    T.assertEqual(document.getElementById('repoPrsRemainingCount').textContent, '1', 'Remaining PR count must be 1');

    window.RepoModule.prSearchTerm = 'targetpr';
    window.RepoModule.filterAndRenderPrs();
    window.RepoModule.openPrBlade(0);
    T.assertEqual(window.BladeController.currentData.title, '#2: TargetPR', 'openPrBlade must index filteredPrs rather than unfiltered prs');
    window.RepoModule.pageSize = 25;
  });

  T.test('Phase 3.2: AccessModule queries ACLs, uses subjectlookup, and deduplicates unique users per role', async () => {
    window.AzdoSecurity.AuthManager.setSession({ org: 'test-org', token: 'pat-123', authType: 'pat' });
    const origFetch = window.fetch;
    let subjectLookupCalled = false;
    window.fetch = async (url) => {
      if (url.includes('/_apis/projects/ProjA?')) {
        return new Response(JSON.stringify({ id: 'pid-1', name: 'ProjA' }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/_apis/graph/descriptors/pid-1')) {
        return new Response(JSON.stringify({ value: 'scp.projA' }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/_apis/securitynamespaces')) {
        return new Response(JSON.stringify({
          value: [{ name: 'Project', namespaceId: 'ns-proj', actions: [{ bit: 1, displayName: 'GenericRead' }, { bit: 2, displayName: 'ManageProperties' }] }]
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/_apis/accesscontrollists/ns-proj')) {
        return new Response(JSON.stringify({
          value: [{ acesDictionary: { 'Microsoft.TeamFoundation.Identity;desc-admin-1': { allow: 3, deny: 0, extendedInfo: { inheritedAllow: 1, effectiveAllow: 3 } } } }]
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/_apis/graph/groups')) {
        return new Response(JSON.stringify({
          value: [
            { displayName: 'Project Administrators', principalName: '[ProjA]\\Project Administrators', descriptor: 'desc-admin-1', scopeDescriptor: 'scp.projA' },
            { displayName: 'Release Administrators', principalName: '[ProjA]\\Release Administrators', descriptor: 'desc-admin-2', scopeDescriptor: 'scp.projA' }
          ]
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/_apis/graph/memberships/')) {
        return new Response(JSON.stringify({ value: [{ memberDescriptor: 'u-1' }] }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/_apis/graph/subjectlookup')) {
        subjectLookupCalled = true;
        return new Response(JSON.stringify({
          value: { 'u-1': { displayName: 'Bob Admin', principalName: 'bob@contoso.com', mailAddress: 'bob@contoso.com', subjectKind: 'user' } }
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response(JSON.stringify({ value: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
    };

    try {
      await window.AccessModule.fetch('test-org', 'ProjA', '', '');
      T.assert(subjectLookupCalled, 'AccessModule should batch-resolve via subjectlookup');
      const adminGroup = window.AccessModule.allItems.find(i => i.GroupName === 'Project Administrators');
      T.assert(adminGroup.Permissions.includes('GenericRead') && adminGroup.Permissions.includes('[Inherited]'), 'Permissions must reflect real ACL actions and inherited flag');
      T.assertEqual(document.getElementById('accessValAdmins').textContent, '1', 'Same user in two Admin groups must deduplicate to 1');
    } finally {
      window.fetch = origFetch;
      window.AzdoSecurity.AuthManager.clearSession('test_cleanup');
    }
  });

  T.test('Phase 3.3: ActivityModule filterAndRender(term) filters commits accurately', () => {
    window.ActivityModule.allCommits = [
      { commitId: '1111', msg: 'Fix login bug', author: 'Alice', authorEmail: 'alice@x.com', repo: 'Web', branch: 'main', date: 'Today', url: 'https://dev.azure.com/o/p/_git/Web/commit/1111' },
      { commitId: '2222', msg: 'Update docs', author: 'Bob', authorEmail: 'bob@x.com', repo: 'Docs', branch: 'main', date: 'Today', url: 'https://dev.azure.com/o/p/_git/Docs/commit/2222' }
    ];
    window.ActivityModule.filterAndRender('login');
    T.assertEqual(window.ActivityModule.commits.length, 1, 'filterAndRender(term) must update searchTerm and filter commits');
    T.assertEqual(window.ActivityModule.commits[0].commitId, '1111', 'Matching commit should remain');
  });

  T.test('Phase 3.4: AgentPoolModule does not misclassify Self-Hosted pools and respects enabled flag', async () => {
    window.AzdoSecurity.AuthManager.setSession({ org: 'test-org', token: 'pat-123', authType: 'pat' });
    const origFetch = window.fetch;
    window.fetch = async (url) => {
      if (url.includes('/packages/agent')) {
        return new Response(JSON.stringify({ value: [{ version: '3.250.0' }] }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/queues?')) {
        return new Response(JSON.stringify({
          value: [
            { id: 1, name: 'Self-Hosted Linux Pool', pool: { id: 10, isHosted: false } },
            { id: 2, name: 'Azure Pipelines', pool: { id: 20, isHosted: true } }
          ]
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/pools/10/agents')) {
        return new Response(JSON.stringify({
          value: [
            { id: 101, name: 'runner-1', status: 'online', enabled: true, version: '3.249.0' },
            { id: 102, name: 'runner-2', status: 'online', enabled: false, version: '3.250.0' }
          ]
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response(JSON.stringify({ value: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
    };

    try {
      await window.AgentPoolModule.fetch('test-org', 'ProjA', '', 'all');
      const selfHostedPool = window.AgentPoolModule.allDetailedPools.find(p => p.name === 'Self-Hosted Linux Pool');
      T.assertEqual(selfHostedPool.isHosted, false, '"Self-Hosted Linux Pool" must NOT be classified as Azure Hosted');
      T.assertEqual(selfHostedPool.onlineAgentsCount, 1, 'Disabled online agent must not count as online & ready');
      T.assertEqual(document.getElementById('poolValOnlineAgents').textContent, '1', 'Total online self-hosted agents must be 1');
    } finally {
      window.fetch = origFetch;
      window.AzdoSecurity.AuthManager.clearSession('test_cleanup');
    }
  });

  T.test('Phase 3.5: ServiceConnectionModule audits pipelinePermissions and fixes "other" type overlap', async () => {
    window.AzdoSecurity.AuthManager.setSession({ org: 'test-org', token: 'pat-123', authType: 'pat' });
    const origFetch = window.fetch;
    window.fetch = async (url) => {
      if (url.includes('/_apis/serviceendpoint/endpoints')) {
        return new Response(JSON.stringify({
          value: [
            { id: 'ep-1', name: 'ACRConn', type: 'dockerregistry', url: 'https://myacr.azurecr.io', isReady: true, authorization: { scheme: 'WorkloadIdentityFederation' }, data: {} },
            { id: 'ep-2', name: 'SonarConn', type: 'sonarqube', url: 'https://sonar.contoso.com', isReady: true, authorization: { scheme: 'Token' }, data: {} }
          ]
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('pipelinePermissions/endpoint/ep-1')) {
        return new Response(JSON.stringify({ allPipelines: { authorized: false }, pipelines: [{ id: 1, authorized: true }] }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('pipelinePermissions/endpoint/ep-2')) {
        return new Response(JSON.stringify({ allPipelines: { authorized: true }, pipelines: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response(JSON.stringify({ value: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
    };

    try {
      await window.ServiceConnectionModule.fetch('test-org', 'ProjA', '', 'other', 'sonar.contoso.com');
      T.assertEqual(window.ServiceConnectionModule.endpoints.length, 1, 'Search by target URL and filter by other must match SonarConn');
      T.assertEqual(window.ServiceConnectionModule.endpoints[0].allowAllPipelines, true, 'Pipeline unrestricted flag must be captured');
      T.assertEqual(document.getElementById('scValAttention').textContent, '1', 'Unrestricted pipeline access must flag attentionCount');
    } finally {
      window.fetch = origFetch;
      window.AzdoSecurity.AuthManager.clearSession('test_cleanup');
    }
  });

  T.test('Phase 3.6: WorkItemModule handles >100 items, object AssignedTo, and preserves State with Blocked chip', async () => {
    window.AzdoSecurity.AuthManager.setSession({ org: 'test-org', token: 'pat-123', authType: 'pat' });
    const origFetch = window.fetch;
    const ids120 = Array.from({ length: 120 }, (_, i) => ({ id: i + 1 }));
    window.fetch = async (url) => {
      if (url.includes('/_apis/wit/wiql')) {
        return new Response(JSON.stringify({ workItems: ids120 }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/_apis/wit/workitems?')) {
        const match = url.match(/ids=([^&]+)/);
        const batchIds = match ? match[1].split(',').map(Number) : [];
        return new Response(JSON.stringify({
          value: batchIds.map(id => ({
            id,
            fields: {
              'System.Title': `Item ${id}`,
              'System.WorkItemType': 'User Story',
              'System.State': 'Active',
              'System.Tags': id === 1 ? 'blocked' : '',
              'System.AssignedTo': { displayName: 'Jane Doe', uniqueName: 'jane@contoso.com' }
            }
          }))
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response(JSON.stringify({ value: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
    };

    try {
      await window.WorkItemModule.fetch('test-org', 'ProjA', '', '');
      T.assertEqual(window.WorkItemModule.allItems.length, 120, 'Must fetch beyond 100-item legacy cap');
      T.assertEqual(window.WorkItemModule.allItems[0].assigned, 'Jane Doe', 'Object AssignedTo must not produce [object Object]');
      const stateHtml = window.WorkItemModule.getStateBadge('Active', true);
      T.assert(stateHtml.includes('Active') && stateHtml.includes('Blocked'), 'State badge must show real state alongside Blocked chip');
    } finally {
      window.fetch = origFetch;
      window.AzdoSecurity.AuthManager.clearSession('test_cleanup');
    }
  });
})(window.TestRunner);
