// Phase 8: Azure DevOps Extension SDK Integration & Theme Sync Tests
(function (T) {
  T.test('Phase 8.1: AzdoExtensionAdapter detects embedded context and extracts host org/project/theme', async (t) => {
    const adapter = window.AzdoExtensionAdapter;
    t.assert(!!adapter, 'AzdoExtensionAdapter must be exposed globally');

    const origSDK = window.SDK;
    let initCalled = false;
    let notifySucceededCalled = false;
    window.SDK = {
      init: async () => { initCalled = true; },
      ready: async () => {},
      getHost: () => ({ id: 'h1', name: 'contoso-enterprise' }),
      getUser: () => ({ id: 'u-guid-1', displayName: 'Enterprise Admin' }),
      getConfiguration: () => ({ theme: { name: 'Dark Theme' } }),
      getService: async () => ({
        getProject: async () => ({ id: 'proj-guid-1', name: 'PlatformCore' })
      }),
      notifyLoadSucceeded: () => { notifySucceededCalled = true; }
    };

    try {
      let syncedTheme = '';
      const ctx = await adapter.initExtensionContext((th) => { syncedTheme = th; });
      t.assertEqual(initCalled, true, 'SDK.init called');
      t.assertEqual(notifySucceededCalled, true, 'SDK.notifyLoadSucceeded called');
      t.assertEqual(ctx.embedded, true, 'Embedded mode detected');
      t.assertEqual(ctx.sdkType, 'SDK', 'Recognized modern SDK');
      t.assertEqual(ctx.org, 'contoso-enterprise', 'Host organization extracted & sanitized');
      t.assertEqual(ctx.project, 'PlatformCore', 'Host project extracted cleanly');
      t.assertEqual(syncedTheme, 'dark', 'Dark theme synced from host SDK');
      t.assert(document.body.classList.contains('azdo-embedded-host'), 'Body applies azdo-embedded-host class');
    } finally {
      window.SDK = origSDK;
      document.body.classList.remove('azdo-embedded-host');
    }
  });

  T.test('Phase 8.2: Local zero-CDN Chart adapter renders cartesian and circular charts cleanly', (t) => {
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 180;
    const ctx = canvas.getContext('2d');
    const chart = new window.Chart(ctx, {
      type: 'bar',
      data: {
        labels: ['Day 1', 'Day 2', 'Day 3'],
        datasets: [{ label: 'Deploys', data: [2, 5, 3], backgroundColor: '#0078d4' }]
      }
    });
    t.assert(typeof chart.update === 'function' && typeof chart.destroy === 'function', 'Chart exposes update and destroy methods');
    chart.update();
    chart.destroy();

    const pie = new window.Chart(ctx, {
      type: 'doughnut',
      data: {
        labels: ['Passed', 'Failed'],
        datasets: [{ data: [18, 2], backgroundColor: ['#107c10', '#d13438'] }]
      }
    });
    t.assert(!!pie.canvas, 'Circular chart bound to canvas');
    pie.destroy();
  });
})(window.TestRunner);
