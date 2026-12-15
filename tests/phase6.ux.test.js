// Phase 6: UX, Accessibility, Widget Customization, Feedback & Retry Tests
(function (T) {
  T.test('Phase 6.1: Dashboard widget customization saves preferences and resets cleanly', (t) => {
    localStorage.removeItem(window.HubApp.getDashboardWidgetPrefKey());
    window.HubApp.openDashEditModal();
    const modal = document.getElementById('dashEditModal');
    t.assert(!modal.classList.contains('hidden'), 'dashEditModal should open');

    const burndownCb = document.querySelector('.dash-widget-toggle[value="widgetSprintBurndown"]');
    t.assert(!!burndownCb, 'widgetSprintBurndown checkbox should exist');
    burndownCb.checked = false;
    window.HubApp.saveDashboardWidgetPrefsFromModal();

    t.assert(modal.classList.contains('hidden'), 'dashEditModal closes on save');
    t.assert(document.getElementById('widgetSprintBurndown').classList.contains('hidden'), 'Unchecked widget is hidden');
    t.assert(!document.getElementById('widgetPipelineHealth').classList.contains('hidden'), 'Checked widget remains visible');

    const reloaded = window.HubApp.loadDashboardWidgetPrefs();
    t.assertEqual(reloaded.widgetSprintBurndown, false, 'Preference persisted to localStorage');

    window.HubApp.resetDashboardWidgetPrefs();
    t.assert(!document.getElementById('widgetSprintBurndown').classList.contains('hidden'), 'Reset restores hidden widgets');
  });

  T.test('Phase 6.2: Feedback submission refuses empty input and exports sanitized report on valid text', (t) => {
    const textarea = document.getElementById('feedbackComment');
    const errEl = document.getElementById('feedbackStatusMsg');
    textarea.value = 'too short';

    const failRes = window.HubApp.submitFeedbackReport();
    t.assertEqual(failRes.submitted, false, 'Short feedback must not succeed');
    t.assert(!errEl.classList.contains('hidden'), 'Validation error message should be shown');

    textarea.value = 'Pipeline table sort works great. token=supersecrettoken123456';
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = () => 'blob:test-feedback';
    URL.revokeObjectURL = () => { };
    try {
      const okRes = window.HubApp.submitFeedbackReport();
      t.assertEqual(okRes.submitted, true, 'Valid feedback export returns submitted=true');
      t.assert(!String(okRes.payload.comment).includes('supersecrettoken123456'), 'Feedback export must redact secrets');
      t.assertEqual(textarea.value, '', 'Textarea cleared after successful export');
    } finally {
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevokeObjectURL;
    }
  });

  T.test('Phase 6.3: Error status banner exposes working Retry callback and clears on success', (t) => {
    let retried = 0;
    window.HubApp.setStatus('Network timeout from Azure DevOps', 'error', () => {
      retried++;
    });

    const retryBtn = document.getElementById('btnStatusRetry');
    const textEl = document.getElementById('statusBarText');
    t.assert(!retryBtn.classList.contains('hidden'), 'Retry button appears on recoverable error');
    t.assert(textEl.textContent.includes('Network timeout'), 'Status text set properly');

    retryBtn.click();
    t.assertEqual(retried, 1, 'Clicking Retry invokes stored retry action');

    window.HubApp.setStatus('Recovered successfully', 'success');
    t.assert(retryBtn.classList.contains('hidden'), 'Retry button hides on non-error status');
  });

  T.test('Phase 6.4: Interactive table column sorting orders rows numerically and updates aria-sort', (t) => {
    const host = document.getElementById('mainDashboard');
    const table = document.createElement('table');
    table.className = 'portal-table';
    table.id = 'phase6SortTestTable';
    table.innerHTML = `
      <thead><tr><th id="p6ThName">Name</th><th id="p6ThScore">Score</th></tr></thead>
      <tbody>
        <tr><td>Charlie</td><td>25</td></tr>
        <tr><td>Alice</td><td>100</td></tr>
        <tr><td>Bob</td><td>5</td></tr>
      </tbody>
    `;
    host.appendChild(table);
    try {
      window.HubApp.enableTableSorting();
      const scoreTh = document.getElementById('p6ThScore');
      scoreTh.click();
      t.assertEqual(scoreTh.getAttribute('aria-sort'), 'ascending', 'First click sorts ascending');
      let firstRowName = table.querySelectorAll('tbody tr')[0].children[0].textContent;
      t.assertEqual(firstRowName, 'Bob', 'Lowest numeric score (5) moves first on ascending sort');

      scoreTh.click();
      t.assertEqual(scoreTh.getAttribute('aria-sort'), 'descending', 'Second click sorts descending');
      firstRowName = table.querySelectorAll('tbody tr')[0].children[0].textContent;
      t.assertEqual(firstRowName, 'Alice', 'Highest numeric score (100) moves first on descending sort');
    } finally {
      table.remove();
    }
  });

  T.test('Phase 6.5: ARIA state toggles work across Project Picker and Blade Tabs', (t) => {
    const picker = document.getElementById('azDashTeamPicker');
    window.HubApp.cachedProjects = [{ id: 'p1', name: 'CoreApp' }];
    window.HubApp.openDashboardProjectMenu();
    t.assertEqual(picker.getAttribute('aria-expanded'), 'true', 'Opening project picker sets aria-expanded=true');

    window.HubApp.closeDashboardProjectMenu();
    t.assertEqual(picker.getAttribute('aria-expanded'), 'false', 'Closing project picker sets aria-expanded=false');

    window.BladeController.switchTab('raw');
    const rawTab = document.querySelector('.blade-tab-btn[data-tab="raw"]');
    const overviewTab = document.querySelector('.blade-tab-btn[data-tab="overview"]');
    t.assertEqual(rawTab.getAttribute('aria-selected'), 'true', 'Active blade tab has aria-selected=true');
    t.assertEqual(overviewTab.getAttribute('aria-selected'), 'false', 'Inactive blade tab has aria-selected=false');
  });

  T.test('Phase 6.6: Responsive drawer helpers collapse sidebar cleanly and update aria-expanded', (t) => {
    const layout = document.getElementById('appLayout');
    const toggleBtn = document.getElementById('btnToggleSidebar');
    layout.classList.remove('sidebar-collapsed');
    toggleBtn.setAttribute('aria-expanded', 'true');

    window.HubApp.collapseSidebarForViewport();
    t.assert(layout.classList.contains('sidebar-collapsed'), 'collapseSidebarForViewport collapses sidebar');
    t.assertEqual(toggleBtn.getAttribute('aria-expanded'), 'false', 'Sidebar toggle reflects collapsed aria state');
  });

  T.test('Phase 6.7: Production index.html maintains zero horizontal overflow across mobile, tablet, laptop, monitor, and 4K widths', async (t) => {
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.left = '-9999px';
    iframe.style.top = '0';
    iframe.style.height = '900px';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    try {
      await new Promise((resolve, reject) => {
        iframe.onload = resolve;
        iframe.onerror = reject;
        iframe.src = '../index.html';
      });
      await new Promise(r => setTimeout(r, 80));

      const doc = iframe.contentDocument;
      const win = iframe.contentWindow;
      const widths = [375, 768, 1280, 1920, 2560];
      for (const w of widths) {
        iframe.style.width = `${w}px`;
        // Verify both Step 1/2 wizard and Step 3 workspace layout
        win.HubApp.goToScreen(1);
        await new Promise(r => setTimeout(r, 20));
        t.assert(doc.documentElement.scrollWidth <= w + 1, `Step 1 scrollWidth (${doc.documentElement.scrollWidth}) must fit viewport ${w}px`);

        win.HubApp.goToScreen(3);
        win.HubApp.syncResponsiveSidebar(true);
        await new Promise(r => setTimeout(r, 20));
        t.assert(doc.documentElement.scrollWidth <= w + 1, `Step 3 scrollWidth (${doc.documentElement.scrollWidth}) must fit viewport ${w}px`);
        if (w <= 960) {
          t.assert(doc.getElementById('appLayout').classList.contains('sidebar-collapsed'), `Sidebar auto-collapses on ${w}px viewport`);
        }
        if (w === 375) {
          doc.body.classList.remove('azdo-embedded-host');
          const connText = doc.getElementById('suiteConnectionText');
          if (connText) connText.innerHTML = '<span class="portal-role-tag user-tag">Member</span> Long Name User';
          await new Promise(r => setTimeout(r, 20));
          const btnIds = ['suiteEnvBadge', 'btnThemeToggle', 'btnSwitchOrg', 'btnLogout'];
          const heights = btnIds.map(id => doc.getElementById(id).getBoundingClientRect().height);
          const uniqueHeights = Array.from(new Set(heights.map(h => Math.round(h))));
          t.assert(uniqueHeights.length === 1 && uniqueHeights[0] === 32, `Mobile header controls must share identical 32px height (got ${JSON.stringify(heights)})`);
          t.assert(doc.documentElement.scrollWidth <= w + 1, `Standalone 375px header scrollWidth (${doc.documentElement.scrollWidth}) must not overflow`);
        }
      }
    } finally {
      iframe.remove();
    }
  });
})(window.TestRunner);
