// Azure DevOps Intelligence Hub - Comprehensive Project Overview Dashboard
window.DashboardModule = {
  currentProject: '',
  currentOrg: '',
  currentPat: '',
  currentTimeRange: '7d', // '24h' | '7d' | '30d'
  pipelineHealthChart: null,
  workItemDistChart: null,
  burndownChart: null,
  cfdChart: null,
  serviceHitsChart: null,
  serviceHitsScope: 'project',
  serviceHitUnsubscribe: null,
  serviceHitRenderTimer: null,
  eventsBound: false,
  cachedProjects: [],
  lastPipelineHealth: null,
  lastWorkItemDist: null,
  lastBurndownData: null,
  lastCfdData: null,
  isLoading: false,

  escapeHtml(str) {
    return window.AzdoSecurity ? window.AzdoSecurity.escapeHtml(str) : String(str || '');
  },

  formatRelativeTime(dateInput) {
    if (!dateInput) return '—';
    const date = new Date(dateInput);
    if (isNaN(date.getTime())) return '—';
    const seconds = Math.floor((new Date() - date) / 1000);
    if (seconds < 60) return 'Just now';
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    if (days < 30) return `${days}d ago`;
    return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  },

  getTimeRangeCutoff() {
    const now = new Date();
    if (this.currentTimeRange === '24h') {
      return new Date(now.getTime() - 24 * 60 * 60 * 1000);
    }
    if (this.currentTimeRange === '30d') {
      return new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    }
    // Default: 7 days
    return new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  },

  getAuthHeader() {
    if (window.AzdoSecurity) {
      const h = window.AzdoSecurity.getAuthHeader();
      if (h) return h;
    }
    if (window.HubApp && typeof window.HubApp.getAuthHeader === 'function') {
      return window.HubApp.getAuthHeader();
    }
    return '';
  },

  setLoading(show) {
    this.isLoading = show;
    const overlay = document.getElementById('azDashLoadingOverlay');
    if (overlay) {
      if (show) overlay.classList.remove('hidden');
      else overlay.classList.add('hidden');
    }
  },

  updateLastUpdatedTimestamp() {
    const now = new Date();
    const timeStr = now.toLocaleTimeString(undefined, { hour12: false });
    const textEl = document.getElementById('dashLastUpdatedText');
    if (textEl) {
      textEl.textContent = `Last updated: ${timeStr}`;
    }
  },

  async fetchApi(urlPath, options = {}) {
    const rawOrg = this.currentOrg;
    const org = window.AzdoSecurity ? window.AzdoSecurity.sanitizeOrgSlug(rawOrg) : rawOrg;
    const auth = this.getAuthHeader();
    if (!org || !auth) return null;

    const fullUrl = urlPath.startsWith('http')
      ? urlPath
      : `https://dev.azure.com/${encodeURIComponent(org)}/${String(urlPath).replace(/^\/+/, '')}`;

    if (window.AzdoEnterpriseClient) {
      try {
        return await window.AzdoEnterpriseClient.fetchJson(fullUrl, {
          method: options.method || 'GET',
          org,
          project: this.currentProject || '*',
          userId: window.HubApp?.currentUser?.id || 'active',
          headers: {
            'Authorization': auth,
            ...(options.headers || {})
          },
          body: options.body,
          bypassCache: !!options.bypassCache,
          useCache: options.useCache !== false
        });
      } catch (_) {
        return null;
      }
    }

    const controller = window.AzdoSecurity?.AuthManager?.registerAbortController();
    try {
      const fetchOptions = {
        method: options.method || 'GET',
        headers: {
          'Authorization': auth,
          'Accept': 'application/json',
          ...(options.body ? { 'Content-Type': 'application/json' } : {}),
          ...(options.headers || {})
        },
        signal: controller ? controller.signal : undefined,
        ...(options.body ? { body: options.body } : {})
      };

      const res = await fetch(fullUrl, fetchOptions);

      if (res.status === 203 || res.status === 401 || !res.ok) {
        return null;
      }

      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('json')) {
        return null;
      }

      return await res.json();
    } catch (err) {
      return null;
    } finally {
      window.AzdoSecurity?.AuthManager?.releaseAbortController(controller);
    }
  },

  reset() {
    this.currentProject = '';
    this.currentOrg = '';
    this.currentPat = '';
    this.cachedProjects = [];
    this.lastPipelineHealth = null;
    this.lastWorkItemDist = null;
    this.lastBurndownData = null;
    this.lastCfdData = null;

    // Destroy active charts
    if (this.pipelineHealthChart) {
      this.pipelineHealthChart.destroy();
      this.pipelineHealthChart = null;
    }
    if (this.workItemDistChart) {
      this.workItemDistChart.destroy();
      this.workItemDistChart = null;
    }
    if (this.burndownChart) {
      this.burndownChart.destroy();
      this.burndownChart = null;
    }
    if (this.cfdChart) {
      this.cfdChart.destroy();
      this.cfdChart = null;
    }
    if (this.serviceHitsChart) {
      this.serviceHitsChart.destroy();
      this.serviceHitsChart = null;
    }

    // Clear chart canvases
    ['azDashPipelineHealthCanvas', 'azDashWorkItemDistCanvas', 'azDashBurndownCanvas', 'azDashCfdCanvas', 'azDashServiceHitsCanvas'].forEach(id => {
      const c = document.getElementById(id);
      if (c) {
        const ctx = c.getContext('2d');
        if (ctx) ctx.clearRect(0, 0, c.width, c.height);
      }
    });
    this.renderServiceHitsOverview('');
    document.getElementById('azDashWorkItemDistNotice')?.classList.add('hidden');
    document.getElementById('azDashBurndownNotice')?.classList.add('hidden');
    document.getElementById('azDashCfdNotice')?.classList.add('hidden');

    // Reset 8 Summary Cards
    ['dashValTotalProjects', 'dashValTotalRepos', 'dashValTotalPipelines', 'dashValTotalBuilds',
      'dashValTotalAgentPools', 'dashValTotalAgents', 'dashValTotalServiceConnections', 'dashValTotalWorkItems'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.textContent = '—';
      });
    const chipBuildsPassed = document.getElementById('dashChipBuildsPassed');
    if (chipBuildsPassed) chipBuildsPassed.textContent = '0 Passed';
    const chipBuildsFailed = document.getElementById('dashChipBuildsFailed');
    if (chipBuildsFailed) chipBuildsFailed.textContent = '0 Failed';
    const chipAgentsOnline = document.getElementById('dashChipAgentsOnline');
    if (chipAgentsOnline) chipAgentsOnline.textContent = '0 Online';
    const chipAgentsOffline = document.getElementById('dashChipAgentsOffline');
    if (chipAgentsOffline) chipAgentsOffline.textContent = '0 Offline';
    const chipConnActive = document.getElementById('dashChipConnectionsActive');
    if (chipConnActive) chipConnActive.textContent = '0 Active';
    const chipWiActive = document.getElementById('dashChipActiveWorkItems');
    if (chipWiActive) chipWiActive.textContent = '0 Active';
    const chipWiBugs = document.getElementById('dashChipBugsCount');
    if (chipWiBugs) chipWiBugs.textContent = '0 Bugs';

    // Reset Critical Alerts Banner
    const alertsBanner = document.getElementById('azDashCriticalAlertsBanner');
    if (alertsBanner) alertsBanner.classList.add('hidden');
    const alertsList = document.getElementById('azDashCriticalAlertsList');
    if (alertsList) alertsList.innerHTML = '';

    // Reset KPI Card 1: Work Items
    const elWiActive = document.getElementById('dashKpiActiveWorkItems');
    if (elWiActive) elWiActive.textContent = '—';
    const elWiScope = document.getElementById('dashKpiTotalScopeBadge');
    if (elWiScope) elWiScope.textContent = '0 items';
    const elWiBugs = document.getElementById('dashKpiBugsCount');
    if (elWiBugs) elWiBugs.textContent = '0';
    const elWiClosed = document.getElementById('dashKpiClosedCount');
    if (elWiClosed) elWiClosed.textContent = '0';
    const elWiProg = document.getElementById('dashKpiWorkItemsProgress');
    if (elWiProg) elWiProg.style.width = '0%';

    // Reset KPI Card 2: Pipelines
    const elPipeRate = document.getElementById('dashKpiPipelinePassRate');
    if (elPipeRate) elPipeRate.textContent = '—';
    const elPipeBadge = document.getElementById('dashKpiPipelineRateBadge');
    if (elPipeBadge) elPipeBadge.textContent = '0% Pass';
    const elPipeTotal = document.getElementById('dashKpiPipelineTotalRuns');
    if (elPipeTotal) elPipeTotal.textContent = '0';
    const elPipePassed = document.getElementById('dashKpiPipelinePassed');
    if (elPipePassed) elPipePassed.textContent = '0';
    const elPipeFailed = document.getElementById('dashKpiPipelineFailed');
    if (elPipeFailed) elPipeFailed.textContent = '0';
    const elPipeRunning = document.getElementById('dashKpiPipelineRunning');
    if (elPipeRunning) elPipeRunning.textContent = '0';
    const elPipeProg = document.getElementById('dashKpiPipelineProgress');
    if (elPipeProg) elPipeProg.style.width = '0%';

    // Reset KPI Card 3: Repos & PRs
    const elPrCount = document.getElementById('dashKpiOpenPrsCount');
    if (elPrCount) elPrCount.textContent = '—';
    const elReposBadge = document.getElementById('dashKpiReposCountBadge');
    if (elReposBadge) elReposBadge.textContent = '0 Repos';
    const elActiveRepos = document.getElementById('dashKpiActiveReposCount');
    if (elActiveRepos) elActiveRepos.textContent = '0';
    const elActiveBranches = document.getElementById('dashKpiActiveBranchesCount');
    if (elActiveBranches) elActiveBranches.textContent = '0';
    const elPrProg = document.getElementById('dashKpiPrProgress');
    if (elPrProg) elPrProg.style.width = '0%';

    // Reset KPI Card 4: Infrastructure
    const elPools = document.getElementById('dashKpiOnlinePoolsCount');
    if (elPools) elPools.textContent = '—';
    const elEndpoints = document.getElementById('dashKpiEndpointsCount');
    if (elEndpoints) elEndpoints.textContent = '0';

    // Reset Visual Chart Legends
    ['azLegendPipePassed', 'azLegendPipeFailed', 'azLegendPipeRunning',
      'azLegendWiNew', 'azLegendWiActive', 'azLegendWiTesting', 'azLegendWiClosed'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.textContent = '0';
      });

    const ratioBadge = document.getElementById('dashPipelineHealthRatio');
    if (ratioBadge) ratioBadge.textContent = '—';

    const wiBadge = document.getElementById('dashWorkItemTotalCountBadge');
    if (wiBadge) wiBadge.textContent = '0 Total';

    // Reset Open PRs Table
    const prContainer = document.getElementById('azDashOpenPrContainer');
    if (prContainer) {
      prContainer.innerHTML = `
        <div class="az-empty-dash-state" style="padding:24px 0;">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
            <circle cx="18" cy="18" r="3"></circle>
            <circle cx="6" cy="6" r="3"></circle>
            <path d="M13 6h3a2 2 0 0 1 2 2v7"></path>
            <line x1="6" y1="9" x2="6" y2="21"></line>
          </svg>
          <div style="font-weight:600; margin-top:6px;">No Open Pull Requests</div>
          <div style="font-size:11px; color:var(--text-muted); margin-top:3px;">Select a project or all pull requests are merged and approved.</div>
        </div>
      `;
    }
    const prBadge = document.getElementById('azDashPrCountBadge');
    if (prBadge) prBadge.textContent = '0';

    // Reset Recent Activity List
    const actContainer = document.getElementById('azDashRecentActivityList');
    if (actContainer) {
      actContainer.innerHTML = `
        <div class="az-empty-dash-state" style="padding:24px 0;">
          <div style="font-size:11px; color:var(--text-muted);">No recent project activity recorded.</div>
        </div>
      `;
    }

    // Reset Header & Show No Project Banner
    const teamNameEl = document.getElementById('azDashTeamName');
    if (teamNameEl) teamNameEl.textContent = 'Select a Project';

    const noProjBanner = document.getElementById('azDashNoProjectBanner');
    if (noProjBanner) noProjBanner.classList.remove('hidden');

    const lastUpd = document.getElementById('dashLastUpdatedText');
    if (lastUpd) lastUpd.textContent = 'Last updated: —';
  },

  async init(org, project, pat) {
    const cleanOrg = window.AzdoSecurity ? window.AzdoSecurity.sanitizeOrgSlug(org) : org;
    if (!cleanOrg || !project) {
      this.reset();
      return;
    }
    if (pat && pat !== '[SESSION]' && window.AzdoSecurity?.AuthManager && !window.AzdoSecurity.AuthManager.isAuthenticated()) {
      window.AzdoSecurity.AuthManager.setSession({ org: cleanOrg, token: pat, authType: 'pat' });
    }
    if (!this.getAuthHeader()) {
      this.reset();
      return;
    }
    if (window.HubApp && typeof window.HubApp.isUserAuthorizedForProject === 'function' && window.HubApp.cachedProjects?.length && !window.HubApp.isUserAuthorizedForProject(project)) {
      this.reset();
      throw new Error(`Access Denied: Not authorized for project "${project}".`);
    }

    this.currentOrg = cleanOrg;
    this.currentProject = project;
    this.currentPat = '';

    const cleanProject = project.trim();
    window.AzdoSecurity?.ServiceHitTracker?.setActiveProject(cleanProject);
    if (!this.serviceHitUnsubscribe && window.AzdoSecurity?.ServiceHitTracker) {
      this.serviceHitUnsubscribe = window.AzdoSecurity.ServiceHitTracker.onChange(() => {
        if (!this.currentProject) return;
        clearTimeout(this.serviceHitRenderTimer);
        this.serviceHitRenderTimer = setTimeout(() => {
          this.renderServiceHitsOverview(this.currentProject);
        }, 120);
      });
    }

    // Read time range selector
    const timeSelect = document.getElementById('dashTimeRangeSelect');
    if (timeSelect) {
      this.currentTimeRange = timeSelect.value || '7d';
    }

    // Update Header Toolbar & Hide No-Project Banner
    const teamNameEl = document.getElementById('azDashTeamName');
    if (teamNameEl) teamNameEl.textContent = cleanProject;

    const noProjBanner = document.getElementById('azDashNoProjectBanner');
    if (noProjBanner) noProjBanner.classList.add('hidden');

    this.bindControls();
    this.setLoading(true);

    const criticalAlerts = {
      p1BugsCount: 0,
      offlineAgentsCount: 0,
      failedMainDeployments: 0
    };

    try {
      // Update Total Projects Summary Card
      let projectsCount = (this.cachedProjects || []).length || (window.HubApp?.cachedProjects || []).length;
      if (projectsCount === 0) {
        try {
          const pData = await this.fetchApi('_apis/projects?api-version=6.0');
          if (pData?.value) {
            projectsCount = pData.value.length;
            this.cachedProjects = pData.value;
          }
        } catch (e) { }
      }
      const elDashProjects = document.getElementById('dashValTotalProjects');
      if (elDashProjects) elDashProjects.textContent = projectsCount > 0 ? projectsCount.toLocaleString() : '—';

      // Concurrently aggregate all Project Overview Metrics
      await Promise.allSettled([
        this.loadWorkItemsOverview(cleanProject, criticalAlerts),
        this.loadPipelinesOverview(cleanProject, criticalAlerts),
        this.loadReposAndPrsOverview(cleanProject),
        this.loadInfrastructureOverview(cleanProject, criticalAlerts),
        this.loadRecentActivityOverview(cleanProject)
      ]);

      // Render the conditional Critical Alerts Banner
      this.renderCriticalAlertsBanner(criticalAlerts);

      // Render Project-Wise App Services Hit Flow & Details
      this.renderServiceHitsOverview(cleanProject);

      // Update Last updated timestamp
      this.updateLastUpdatedTimestamp();
    } catch (err) {
      console.error('Error during dashboard aggregation:', err);
    } finally {
      this.setLoading(false);
    }
  },

  // 1. Work Items Overview (WIQL & Status Distribution & P1 Bugs)
  async loadWorkItemsOverview(cleanProject, criticalAlerts) {
    try {
      const escapedProj = cleanProject.replace(/'/g, "''");
      const wiqlUrls = [
        `${encodeURIComponent(cleanProject)}/_apis/wit/wiql?$top=100&api-version=7.1`,
        `${encodeURIComponent(cleanProject)}/_apis/wit/wiql?$top=100&api-version=6.0`
      ];
      // Progressive WIQL queries: date-bounded first to avoid VS402337 (>20,000 items), then full project
      const candidateQueries = [
        `SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project AND [System.ChangedDate] >= @today - 180 ORDER BY [System.ChangedDate] DESC`,
        `SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project ORDER BY [System.ChangedDate] DESC`,
        `SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = '${escapedProj}' AND [System.ChangedDate] >= @today - 30 ORDER BY [System.ChangedDate] DESC`,
        `SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = '${escapedProj}' ORDER BY [System.ChangedDate] DESC`
      ];

      let wiqlRes = null;
      for (const qText of candidateQueries) {
        for (const wUrl of wiqlUrls) {
          const res = await this.fetchApi(wUrl, {
            method: 'POST',
            body: JSON.stringify({ query: qText })
          });
          if (res && Array.isArray(res.workItems)) {
            wiqlRes = res;
            if (res.workItems.length > 0) break;
          }
        }
        if (wiqlRes && wiqlRes.workItems.length > 0) break;
      }

      const workItemIds = (wiqlRes?.workItems || []).slice(0, 100).map(w => w.id);
      let fullWorkItems = [];

      if (workItemIds.length > 0) {
        const fieldsList = [
          'System.Id', 'System.WorkItemType', 'System.State', 'System.Title',
          'System.AssignedTo', 'System.ChangedDate', 'System.CreatedDate', 'System.IterationPath',
          'Microsoft.VSTS.Common.Severity', 'Microsoft.VSTS.Common.Priority', 'Microsoft.VSTS.Common.ClosedDate',
          'Microsoft.VSTS.Scheduling.RemainingWork', 'Microsoft.VSTS.Scheduling.StoryPoints', 'Microsoft.VSTS.Scheduling.Effort'
        ].join(',');

        for (let i = 0; i < workItemIds.length; i += 50) {
          const chunk = workItemIds.slice(i, i + 50);
          let bData = await this.fetchApi(`${encodeURIComponent(cleanProject)}/_apis/wit/workitems?ids=${chunk.join(',')}&fields=${fieldsList}&errorPolicy=omit&api-version=7.1`);
          if (!bData?.value) {
            bData = await this.fetchApi(`${encodeURIComponent(cleanProject)}/_apis/wit/workitems?ids=${chunk.join(',')}&$expand=all&errorPolicy=omit&api-version=6.0`);
          }
          if (!bData?.value) {
            bData = await this.fetchApi(`_apis/wit/workitems?ids=${chunk.join(',')}&fields=${fieldsList}&errorPolicy=omit&api-version=7.1`);
          }
          if (bData?.value) {
            fullWorkItems.push(...bData.value);
          }
        }
      }

      let activeCount = 0;
      let highPriBugsCount = 0;
      let closedCount = 0;
      let newCount = 0;
      let testingCount = 0;
      let removedCount = 0;

      const typeDistribution = { Stories: 0, Tasks: 0, Bugs: 0, Other: 0 };

      fullWorkItems.forEach(item => {
        const f = item.fields || {};
        const state = (f['System.State'] || '').toLowerCase();
        const type = (f['System.WorkItemType'] || '').toLowerCase();
        const severity = String(f['Microsoft.VSTS.Common.Severity'] || '').toLowerCase();
        const priority = Number(f['Microsoft.VSTS.Common.Priority']) || 0;

        const isRemoved = state === 'removed';
        if (isRemoved) {
          removedCount++;
          return;
        }

        const isClosed = state === 'closed' || state === 'done' || state === 'resolved' || state === 'completed';
        const isBug = type.includes('bug') || type.includes('defect');

        if (isBug) {
          typeDistribution.Bugs++;
          if (!isClosed) {
            const isHighPri = priority === 1 || priority === 2 ||
              severity.includes('1') || severity.includes('2') ||
              severity.includes('critical') || severity.includes('high');
            if (priority === 1 || severity.includes('1') || severity.includes('critical')) {
              criticalAlerts.p1BugsCount++;
            }
            if (isHighPri) {
              highPriBugsCount++;
            }
          }
        } else if (type.includes('story') || type.includes('user story') || type.includes('requirement')) {
          typeDistribution.Stories++;
        } else if (type.includes('task')) {
          typeDistribution.Tasks++;
        } else {
          typeDistribution.Other++;
        }

        if (isClosed) {
          closedCount++;
        } else if (state === 'new' || state === 'to do' || state === 'proposed') {
          newCount++;
        } else if (state.includes('test') || state.includes('review') || state.includes('qa')) {
          testingCount++;
        } else {
          activeCount++;
        }
      });

      const totalScope = fullWorkItems.length - removedCount;
      const completionPct = totalScope > 0 ? Math.round((closedCount / totalScope) * 100) : 0;

      // Update KPI Card 1
      const elActive = document.getElementById('dashKpiActiveWorkItems');
      if (elActive) elActive.textContent = (activeCount + testingCount).toLocaleString();

      const elTotalBadge = document.getElementById('dashKpiTotalScopeBadge');
      if (elTotalBadge) elTotalBadge.textContent = `${totalScope} items`;

      const elBugs = document.getElementById('dashKpiBugsCount');
      if (elBugs) elBugs.textContent = highPriBugsCount.toLocaleString();

      const elClosed = document.getElementById('dashKpiClosedCount');
      if (elClosed) elClosed.textContent = closedCount.toLocaleString();

      const elProg = document.getElementById('dashKpiWorkItemsProgress');
      if (elProg) elProg.style.width = `${completionPct}%`;

      // Update Dynamic Summary Card 8 (Total Work Items)
      const elDashWiTotal = document.getElementById('dashValTotalWorkItems');
      if (elDashWiTotal) elDashWiTotal.textContent = totalScope.toLocaleString();
      const elDashWiActive = document.getElementById('dashChipActiveWorkItems');
      if (elDashWiActive) elDashWiActive.textContent = `${(activeCount + testingCount).toLocaleString()} Active`;
      const elDashWiBugs = document.getElementById('dashChipBugsCount');
      if (elDashWiBugs) elDashWiBugs.textContent = `${highPriBugsCount.toLocaleString()} High-Pri Bugs`;

      // Render Work Item Status Distribution Chart
      this.lastWorkItemDist = {
        newCount,
        activeCount,
        testingCount,
        closedCount,
        totalScope,
        typeDistribution,
        unavailable: !wiqlRes
      };
      this.renderWorkItemDistribution(this.lastWorkItemDist);

      // Load Authentic Sprint Burndown & Cumulative Flow Diagram from real work item revisions
      await this.loadBurndownAndCfd(cleanProject, fullWorkItems);

    } catch (err) {
      console.warn('Error loading work items overview:', err);
    }
  },

  // 2. Pipelines Overview (Pass Rate, Status Breakdown & Health Chart)
  async loadPipelinesOverview(cleanProject, criticalAlerts) {
    try {
      const buildsUrl = `${encodeURIComponent(cleanProject)}/_apis/build/builds?queryOrder=queueTimeDescending&$top=150&api-version=6.0`;
      const bData = await this.fetchApi(buildsUrl);
      const rawBuilds = bData?.value || [];

      // Filter by selected Time Range
      const cutoff = this.getTimeRangeCutoff();
      const builds = rawBuilds.filter(b => {
        const t = new Date(b.finishTime || b.queueTime || b.startTime);
        return !isNaN(t.getTime()) && t >= cutoff;
      });

      let passedCount = 0;
      let failedCount = 0;
      let runningCount = 0;

      builds.forEach(b => {
        const res = (b.result || '').toLowerCase();
        const stat = (b.status || '').toLowerCase();

        if (res === 'succeeded' || res === 'partiallysucceeded') {
          passedCount++;
        } else if (res === 'failed') {
          failedCount++;
        } else if (stat === 'inprogress' || stat === 'notstarted') {
          runningCount++;
        }
      });

      // Verify actual failed deployments via Release Management & YAML Environment Deployment Records (never CI builds)
      try {
        const cleanOrg = window.AzdoSecurity ? window.AzdoSecurity.sanitizeOrgSlug(this.currentOrg) : this.currentOrg;
        if (cleanOrg) {
          const [relDepData, yamlEnvData] = await Promise.allSettled([
            this.fetchApi(`https://vsrm.dev.azure.com/${encodeURIComponent(cleanOrg)}/${encodeURIComponent(cleanProject)}/_apis/release/deployments?api-version=7.1-preview.1&$top=100`),
            this.fetchApi(`${encodeURIComponent(cleanProject)}/_apis/distributedtask/environments?api-version=7.1-preview.1`)
          ]);
          if (relDepData.status === 'fulfilled' && relDepData.value?.value) {
            relDepData.value.value.forEach(dep => {
              const dt = new Date(dep.completedOn || dep.queuedOn);
              if (!isNaN(dt.getTime()) && dt < cutoff) return;
              const ds = String(dep.deploymentStatus || dep.status || '').toLowerCase();
              const envName = String(dep.releaseEnvironment?.name || '').toLowerCase();
              if ((ds.includes('fail') || ds.includes('reject') || dep.deploymentStatus === 16) &&
                  (envName.includes('prod') || envName.includes('main') || envName.includes('release') || !envName)) {
                criticalAlerts.failedMainDeployments++;
              }
            });
          }
          if (yamlEnvData.status === 'fulfilled' && yamlEnvData.value?.value) {
            const prodEnvs = yamlEnvData.value.value.filter(e => {
              const n = (e.name || '').toLowerCase();
              return n.includes('prod') || n.includes('main') || n.includes('release');
            }).slice(0, 6);
            await Promise.all(prodEnvs.map(async (envItem) => {
              const recs = await this.fetchApi(`${encodeURIComponent(cleanProject)}/_apis/distributedtask/environments/${encodeURIComponent(envItem.id)}/environmentdeploymentrecords?top=20&api-version=7.1-preview.1`);
              (recs?.value || []).forEach(r => {
                const dt = new Date(r.finishTime || r.startTime);
                if (!isNaN(dt.getTime()) && dt < cutoff) return;
                if (String(r.result || '').toLowerCase().includes('fail')) {
                  criticalAlerts.failedMainDeployments++;
                }
              });
            }));
          }
        }
      } catch (_) { }

      const totalRuns = passedCount + failedCount + runningCount;
      const evaluated = passedCount + failedCount;
      const passRate = evaluated > 0 ? Math.round((passedCount / evaluated) * 100) : null;

      // Update KPI Card 2
      const elPassRate = document.getElementById('dashKpiPipelinePassRate');
      if (elPassRate) elPassRate.textContent = passRate !== null ? `${passRate}%` : '—';

      const elRateBadge = document.getElementById('dashKpiPipelineRateBadge');
      if (elRateBadge) elRateBadge.textContent = passRate !== null ? `${passRate}% Pass` : 'Insufficient Data';

      const elTotal = document.getElementById('dashKpiPipelineTotalRuns');
      if (elTotal) elTotal.textContent = totalRuns.toLocaleString();

      const elPassed = document.getElementById('dashKpiPipelinePassed');
      if (elPassed) elPassed.textContent = passedCount.toLocaleString();

      const elFailed = document.getElementById('dashKpiPipelineFailed');
      if (elFailed) elFailed.textContent = failedCount.toLocaleString();

      const elRunning = document.getElementById('dashKpiPipelineRunning');
      if (elRunning) elRunning.textContent = runningCount.toLocaleString();

      const elProg = document.getElementById('dashKpiPipelineProgress');
      if (elProg) elProg.style.width = `${passRate !== null ? passRate : 0}%`;

      // Update Chart Header Badge
      const ratioBadge = document.getElementById('dashPipelineHealthRatio');
      if (ratioBadge) {
        if (passRate !== null) {
          ratioBadge.textContent = `${passRate}% Pass Rate`;
          ratioBadge.style.background = passRate >= 80 ? 'rgba(16, 124, 16, 0.15)' : 'rgba(209, 52, 56, 0.15)';
          ratioBadge.style.color = passRate >= 80 ? '#107c10' : '#d13438';
        } else {
          ratioBadge.textContent = 'Insufficient Data';
          ratioBadge.style.background = 'rgba(100, 116, 139, 0.15)';
          ratioBadge.style.color = 'var(--text-muted)';
        }
      }

      // Fetch Pipeline Definitions Count
      let defsCount = null;
      try {
        const defsData = await this.fetchApi(`${encodeURIComponent(cleanProject)}/_apis/build/definitions?api-version=6.0`);
        if (defsData) {
          defsCount = defsData.count ?? (defsData.value || []).length;
        }
      } catch (e) { }

      // Update Dynamic Summary Card 3 (Total Pipelines — never substitute build run count for definition count)
      const elDashPipelines = document.getElementById('dashValTotalPipelines');
      if (elDashPipelines) elDashPipelines.textContent = defsCount !== null ? defsCount.toLocaleString() : '—';
      const elDashPipeHealth = document.getElementById('dashChipPipeHealth');
      if (elDashPipeHealth) elDashPipeHealth.textContent = passRate !== null ? `${passRate}% Build Health` : 'No Evaluated Runs';

      // Update Dynamic Summary Card 4 (Total Builds)
      const elDashBuilds = document.getElementById('dashValTotalBuilds');
      if (elDashBuilds) elDashBuilds.textContent = totalRuns.toLocaleString();
      const elDashPassed = document.getElementById('dashChipBuildsPassed');
      if (elDashPassed) elDashPassed.textContent = `${passedCount.toLocaleString()} Passed`;
      const elDashFailed = document.getElementById('dashChipBuildsFailed');
      if (elDashFailed) elDashFailed.textContent = `${failedCount.toLocaleString()} Failed`;

      // Render Visual 1: Pipeline Health Chart
      this.lastPipelineHealth = { passed: passedCount, failed: failedCount, running: runningCount };
      this.renderPipelineHealthChart(passedCount, failedCount, runningCount);

    } catch (err) {
      console.warn('Error loading pipelines overview:', err);
    }
  },

  // 3. Repositories & Pull Requests (Active Repos, Open PRs Table)
  async loadReposAndPrsOverview(cleanProject) {
    try {
      const reposUrl = `${encodeURIComponent(cleanProject)}/_apis/git/repositories?api-version=7.1-preview.1`;
      const rData = await this.fetchApi(reposUrl);
      const repos = rData?.value || [];

      // Query active pull requests across all project repositories
      let openPrs = [];
      const prsUrl = `${encodeURIComponent(cleanProject)}/_apis/git/pullrequests?searchCriteria.status=active&api-version=6.0&$top=50`;
      const prData = await this.fetchApi(prsUrl);
      openPrs = prData?.value || [];

      if (openPrs.length === 0 && repos.length > 0) {
        for (const repo of repos.slice(0, 4)) {
          const perRepoUrl = `${encodeURIComponent(cleanProject)}/_apis/git/repositories/${repo.id}/pullrequests?searchCriteria.status=active&api-version=6.0&$top=15`;
          const d = await this.fetchApi(perRepoUrl);
          if (d?.value && d.value.length > 0) {
            openPrs.push(...d.value);
          }
        }
      }

      // Filter PRs strictly by selected Time Range (never silently bypass the filter)
      const cutoff = this.getTimeRangeCutoff();
      const filteredPrs = openPrs.filter(pr => {
        const d = new Date(pr.creationDate);
        return !isNaN(d.getTime()) && d >= cutoff;
      });

      // Count actual branches across repositories (never substitute PR count for branch count)
      let totalBranchesCount = null;
      if (repos.length > 0) {
        let branchSum = 0;
        let fetchedAny = false;
        const refResults = await Promise.allSettled(
          repos.slice(0, 12).map(repo =>
            this.fetchApi(`${encodeURIComponent(cleanProject)}/_apis/git/repositories/${encodeURIComponent(repo.id)}/refs?filter=heads/&api-version=6.0`)
          )
        );
        refResults.forEach(res => {
          if (res.status === 'fulfilled' && res.value?.value) {
            fetchedAny = true;
            branchSum += res.value.value.length;
          }
        });
        if (fetchedAny) totalBranchesCount = branchSum;
      }

      // Update KPI Card 3
      const elPrCount = document.getElementById('dashKpiOpenPrsCount');
      if (elPrCount) elPrCount.textContent = filteredPrs.length.toLocaleString();

      const elReposBadge = document.getElementById('dashKpiReposCountBadge');
      if (elReposBadge) elReposBadge.textContent = `${repos.length} Repos`;

      const elActiveRepos = document.getElementById('dashKpiActiveReposCount');
      if (elActiveRepos) elActiveRepos.textContent = repos.length.toLocaleString();

      const elActiveBranches = document.getElementById('dashKpiActiveBranchesCount');
      if (elActiveBranches) elActiveBranches.textContent = totalBranchesCount !== null ? totalBranchesCount.toLocaleString() : '—';

      const elPrProg = document.getElementById('dashKpiPrProgress');
      if (elPrProg) {
        const prFill = Math.min(100, filteredPrs.length * 20);
        elPrProg.style.width = `${prFill}%`;
      }

      // Update Dynamic Summary Card 2 (Total Repositories)
      const elDashRepos = document.getElementById('dashValTotalRepos');
      if (elDashRepos) elDashRepos.textContent = repos.length.toLocaleString();
      const elDashActiveRepos = document.getElementById('dashChipActiveRepos');
      if (elDashActiveRepos) elDashActiveRepos.textContent = `${repos.length} Repos`;

      // Update PR Count Badge
      const prBadge = document.getElementById('azDashPrCountBadge');
      if (prBadge) prBadge.textContent = filteredPrs.length.toLocaleString();

      // Render Visual 3: Open PR Review Status Table (matching selected time range)
      this.renderOpenPrTable(filteredPrs);

    } catch (err) {
      console.warn('Error loading repos and PRs overview:', err);
    }
  },

  // 4. Infrastructure Overview (Agent Pools & Service Connections)
  async loadInfrastructureOverview(cleanProject, criticalAlerts) {
    try {
      let totalPools = 0;
      let hostedPoolsCount = 0;
      let selfHostedPoolsOnline = 0;

      // 1. Agent Pools / Queues
      const queuesUrl = `${encodeURIComponent(cleanProject)}/_apis/distributedtask/queues?api-version=6.0`;
      const qData = await this.fetchApi(queuesUrl);
      let queues = qData?.value || [];
      totalPools = queues.length;

      if (totalPools === 0) {
        const pData = await this.fetchApi('_apis/distributedtask/pools?api-version=6.0');
        const pools = pData?.value || [];
        totalPools = pools.length;
        queues = pools.map(p => ({ id: p.id, name: p.name, pool: p }));
      }

      // 2. Service Endpoints / Cloud Connections
      const epUrl = `${encodeURIComponent(cleanProject)}/_apis/serviceendpoint/endpoints?api-version=6.0`;
      const epData = await this.fetchApi(epUrl);
      const endpointsCount = epData?.value ? epData.value.length : null;

      // Count actual compute agents from self-hosted pools (never fabricate numeric agent counts for hosted pools)
      let selfHostedAgentsTotal = 0;
      let liveOnlineAgents = 0;
      let liveOfflineAgents = 0;

      await Promise.all(queues.map(async (q) => {
        const p = q.pool || q;
        if (p.isHosted) {
          hostedPoolsCount++;
        } else if (p.id) {
          try {
            const aData = await this.fetchApi(`_apis/distributedtask/pools/${encodeURIComponent(p.id)}/agents?api-version=6.0`);
            const ags = aData?.value || [];
            selfHostedAgentsTotal += ags.length;
            let poolHasOnline = false;
            ags.forEach(ag => {
              const isOnline = (ag.status || '').toLowerCase() === 'online' && ag.enabled !== false;
              if (isOnline) {
                liveOnlineAgents++;
                poolHasOnline = true;
              } else {
                liveOfflineAgents++;
              }
            });
            if (poolHasOnline) selfHostedPoolsOnline++;
          } catch (_) { }
        }
      }));

      criticalAlerts.offlineAgentsCount += liveOfflineAgents;
      const healthyPools = hostedPoolsCount + selfHostedPoolsOnline;

      // Update KPI Card 4
      const elPools = document.getElementById('dashKpiOnlinePoolsCount');
      if (elPools) {
        elPools.textContent = totalPools > 0 ? `${healthyPools}/${totalPools}` : 'Unavailable';
      }

      const elEndpoints = document.getElementById('dashKpiEndpointsCount');
      if (elEndpoints) elEndpoints.textContent = endpointsCount !== null ? endpointsCount.toLocaleString() : '—';

      // Update Dynamic Summary Card 5 (Total Agent Pools)
      const elDashPools = document.getElementById('dashValTotalAgentPools');
      if (elDashPools) elDashPools.textContent = totalPools.toLocaleString();
      const elDashPoolsOnline = document.getElementById('dashChipPoolsOnline');
      if (elDashPoolsOnline) elDashPoolsOnline.textContent = `${healthyPools} Healthy (${hostedPoolsCount} Hosted)`;

      // Update Dynamic Summary Card 6 (Total Agents)
      const elDashAgents = document.getElementById('dashValTotalAgents');
      if (elDashAgents) {
        elDashAgents.textContent = selfHostedAgentsTotal > 0
          ? selfHostedAgentsTotal.toLocaleString()
          : (hostedPoolsCount > 0 ? 'Elastic' : '0');
      }
      const elDashAgOnline = document.getElementById('dashChipAgentsOnline');
      if (elDashAgOnline) elDashAgOnline.textContent = `${liveOnlineAgents} Self-Hosted Online`;
      const elDashAgOffline = document.getElementById('dashChipAgentsOffline');
      if (elDashAgOffline) elDashAgOffline.textContent = `${liveOfflineAgents} Offline`;

      // Update Dynamic Summary Card 7 (Total Service Connections)
      const elDashConn = document.getElementById('dashValTotalServiceConnections');
      if (elDashConn) elDashConn.textContent = endpointsCount !== null ? endpointsCount.toLocaleString() : '—';
      const elDashConnActive = document.getElementById('dashChipConnectionsActive');
      if (elDashConnActive) elDashConnActive.textContent = endpointsCount !== null ? `${endpointsCount} Configured` : 'Unavailable';

    } catch (err) {
      console.warn('Error loading infrastructure overview:', err);
    }
  },

  // 5. Recent Activity Stream (Commits, Pipeline Runs & Work Item Updates)
  async loadRecentActivityOverview(cleanProject) {
    try {
      const activities = [];

      // A. Recent Commits
      const reposUrl = `${encodeURIComponent(cleanProject)}/_apis/git/repositories?api-version=7.1-preview.1`;
      const rData = await this.fetchApi(reposUrl);
      const repos = rData?.value || [];

      if (repos.length > 0) {
        for (const primaryRepo of repos.slice(0, 3)) {
          const commitsUrl = `${encodeURIComponent(cleanProject)}/_apis/git/repositories/${primaryRepo.id}/commits?$top=5&api-version=6.0`;
          const cData = await this.fetchApi(commitsUrl);
          (cData?.value || []).forEach(c => {
            activities.push({
              type: 'commit',
              title: c.comment ? c.comment.split('\n')[0] : 'Code commit pushed',
              author: c.author?.name || 'Developer',
              date: c.author?.date || c.committer?.date,
              meta: primaryRepo.name
            });
          });
        }
      }

      // B. Recent Completed Builds
      const buildsUrl = `${encodeURIComponent(cleanProject)}/_apis/build/builds?queryOrder=queueTimeDescending&$top=8&api-version=6.0`;
      const bData = await this.fetchApi(buildsUrl);
      (bData?.value || []).forEach(b => {
        const res = (b.result || 'started').toUpperCase();
        activities.push({
          type: 'build',
          title: `Pipeline ${b.definition?.name || 'Build'} [${res}]`,
          author: b.requestedFor?.displayName || 'CI/CD Engine',
          date: b.finishTime || b.queueTime,
          meta: `Build #${b.buildNumber || b.id}`
        });
      });

      // Filter activities strictly by selected Time Range
      const cutoff = this.getTimeRangeCutoff();
      const filtered = activities.filter(a => {
        const d = new Date(a.date);
        return !isNaN(d.getTime()) && d >= cutoff;
      });

      filtered.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));

      // Render Visual 4: Recent Activity List
      this.renderRecentActivity(filtered.slice(0, 10));

    } catch (err) {
      console.warn('Error loading recent activity:', err);
    }
  },

  // Render Conditional Critical Alerts Banner from authentic alerts only
  renderCriticalAlertsBanner(alerts) {
    const banner = document.getElementById('azDashCriticalAlertsBanner');
    if (!banner) return;
    const p1 = alerts?.p1BugsCount || 0;
    const off = alerts?.offlineAgentsCount || 0;
    const dep = alerts?.failedMainDeployments || 0;

    if (p1 === 0 && off === 0 && dep === 0) {
      banner.classList.add('hidden');
      banner.innerHTML = '';
      return;
    }

    const parts = [];
    if (dep > 0) parts.push(`${dep} failed production/main deployment(s)`);
    if (p1 > 0) parts.push(`${p1} open P1/Critical bug(s)`);
    if (off > 0) parts.push(`${off} offline self-hosted agent(s)`);

    banner.innerHTML = `
      <div class="az-banner-icon" style="color:#d13438;">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path>
          <line x1="12" y1="9" x2="12" y2="13"></line>
          <line x1="12" y1="17" x2="12.01" y2="17"></line>
        </svg>
      </div>
      <div class="az-banner-text">
        <strong>Active Operational Alerts:</strong> ${this.escapeHtml(parts.join(' • '))}.
      </div>
    `;
    banner.classList.remove('hidden');
  },

  // Compute authentic Sprint Burndown series from real work item revision history (never simulated)
  computeSprintBurndownSeries({ startDate, finishDate, today = new Date(), itemsWithRevisions = [] }) {
    const start = new Date(startDate);
    const finish = new Date(finishDate);
    if (isNaN(start.getTime()) || isNaN(finish.getTime()) || finish < start || !itemsWithRevisions.length) {
      return { available: false, reason: 'No active sprint boundaries or sprint work items available.' };
    }

    const startDay = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()));
    const finishDay = new Date(Date.UTC(finish.getUTCFullYear(), finish.getUTCMonth(), finish.getUTCDate()));
    const todayDay = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));

    const labels = [];
    const actualSeries = [];
    const dayDates = [];

    for (let d = new Date(startDay); d <= finishDay; d.setUTCDate(d.getUTCDate() + 1)) {
      dayDates.push(new Date(d));
      labels.push(d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' }));
    }

    let hasAnyEffortData = false;
    let usesRemainingWork = itemsWithRevisions.some(it =>
      (it.revisions || []).some(r => r.fields && r.fields['Microsoft.VSTS.Scheduling.RemainingWork'] !== undefined)
    );

    dayDates.forEach(dayUtc => {
      if (dayUtc > todayDay) {
        actualSeries.push(null); // Future days are not fabricated
        return;
      }
      const endOfDayMs = dayUtc.getTime() + (24 * 60 * 60 * 1000) - 1;
      let dayTotal = 0;
      let dayHadItem = false;

      itemsWithRevisions.forEach(it => {
        const revs = (it.revisions || []).filter(r => {
          const dt = new Date(r.fields?.['System.ChangedDate'] || r.fields?.['System.CreatedDate'] || 0).getTime();
          return !isNaN(dt) && dt <= endOfDayMs;
        });
        if (!revs.length) return;
        const latestRev = revs[revs.length - 1];
        const f = latestRev.fields || {};
        const state = String(f['System.State'] || '').toLowerCase();
        if (state === 'removed') return;

        if (usesRemainingWork) {
          const rw = Number(f['Microsoft.VSTS.Scheduling.RemainingWork']);
          if (Number.isFinite(rw)) {
            dayHadItem = true;
            hasAnyEffortData = true;
            dayTotal += Math.max(0, rw);
          } else if (state === 'closed' || state === 'done') {
            dayHadItem = true;
          }
        } else {
          const sp = Number(f['Microsoft.VSTS.Scheduling.StoryPoints'] ?? f['Microsoft.VSTS.Scheduling.Effort'] ?? 0);
          if (Number.isFinite(sp) && sp > 0) {
            dayHadItem = true;
            hasAnyEffortData = true;
            if (state !== 'closed' && state !== 'done' && state !== 'resolved' && state !== 'completed') {
              dayTotal += sp;
            }
          }
        }
      });

      actualSeries.push(dayHadItem ? Math.round(dayTotal * 10) / 10 : null);
    });

    const firstValid = actualSeries.find(v => v !== null && v > 0);
    if (!hasAnyEffortData || firstValid === undefined) {
      return { available: false, reason: 'Sprint items lack historical Remaining Work or Story Points revisions.' };
    }

    const totalDays = Math.max(1, labels.length - 1);
    const idealSeries = labels.map((_, idx) => Math.round((firstValid * (1 - idx / totalDays)) * 10) / 10);

    return {
      available: true,
      unit: usesRemainingWork ? 'Hours (Remaining Work)' : 'Story Points',
      labels,
      actualSeries,
      idealSeries
    };
  },

  // Compute authentic Cumulative Flow Diagram from real work item state transition revisions (no interpolation)
  computeCumulativeFlowSeries({ daysCount = 7, today = new Date(), itemsWithRevisions = [] }) {
    if (!itemsWithRevisions || itemsWithRevisions.length === 0) {
      return { available: false, reason: 'No work item revision histories available for Cumulative Flow.' };
    }

    const todayUtc = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
    const labels = [];
    const dayEnds = [];
    for (let i = daysCount - 1; i >= 0; i--) {
      const d = new Date(todayUtc);
      d.setUTCDate(d.getUTCDate() - i);
      labels.push(d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' }));
      dayEnds.push(d.getTime() + (24 * 60 * 60 * 1000) - 1);
    }

    const series = { new: [], active: [], testing: [], closed: [] };
    let totalTransitionsObserved = 0;

    dayEnds.forEach(endMs => {
      let cNew = 0, cActive = 0, cTesting = 0, cClosed = 0;
      itemsWithRevisions.forEach(it => {
        const revs = (it.revisions || []).filter(r => {
          const dt = new Date(r.fields?.['System.ChangedDate'] || r.fields?.['System.CreatedDate'] || 0).getTime();
          return !isNaN(dt) && dt <= endMs;
        });
        if (!revs.length) return;
        totalTransitionsObserved++;
        const state = String(revs[revs.length - 1].fields?.['System.State'] || '').toLowerCase();
        if (state === 'removed') return;
        if (state === 'closed' || state === 'done' || state === 'resolved' || state === 'completed') cClosed++;
        else if (state.includes('test') || state.includes('review') || state.includes('qa')) cTesting++;
        else if (state === 'new' || state === 'to do' || state === 'proposed') cNew++;
        else cActive++;
      });
      series.new.push(cNew);
      series.active.push(cActive);
      series.testing.push(cTesting);
      series.closed.push(cClosed);
    });

    if (totalTransitionsObserved === 0) {
      return { available: false, reason: 'No historical work item revisions found within the selected timeframe.' };
    }

    return { available: true, labels, series };
  },

  async loadBurndownAndCfd(cleanProject, fullWorkItems) {
    const bdBadge = document.getElementById('dashBurndownSprintBadge');
    const cfdBadge = document.getElementById('dashCfdWindowBadge');
    const daysCount = this.currentTimeRange === '24h' ? 2 : (this.currentTimeRange === '30d' ? 30 : 7);
    if (cfdBadge) cfdBadge.textContent = `${daysCount}d History`;

    // 1. Fetch active/dated sprint iteration across project or team settings
    let currentIteration = null;
    let sprintItems = [];
    try {
      const iterRes = await this.fetchApi(`${encodeURIComponent(cleanProject)}/_apis/work/teamsettings/iterations?$timeframe=current&api-version=7.1-preview.1`);
      currentIteration = (iterRes?.value || [])[0] || null;
      let teamScopePrefix = encodeURIComponent(cleanProject);

      // If project default team has no current iteration or dates, inspect project teams & recent iterations
      if (!currentIteration?.id || !currentIteration?.attributes?.startDate) {
        const teamsRes = await this.fetchApi(`_apis/projects/${encodeURIComponent(cleanProject)}/teams?$top=8&api-version=7.1-preview.3`);
        for (const team of (teamsRes?.value || [])) {
          const tPrefix = `${encodeURIComponent(cleanProject)}/${encodeURIComponent(team.id || team.name)}`;
          const tCur = await this.fetchApi(`${tPrefix}/_apis/work/teamsettings/iterations?$timeframe=current&api-version=7.1-preview.1`);
          const foundCur = (tCur?.value || []).find(it => it.attributes?.startDate && it.attributes?.finishDate);
          if (foundCur) {
            currentIteration = foundCur;
            teamScopePrefix = tPrefix;
            break;
          }
        }
      }

      if (!currentIteration?.id) {
        const allIterRes = await this.fetchApi(`${teamScopePrefix}/_apis/work/teamsettings/iterations?api-version=7.1-preview.1`);
        const dated = (allIterRes?.value || []).filter(it => it.attributes?.startDate && it.attributes?.finishDate);
        dated.sort((a, b) => new Date(b.attributes.finishDate) - new Date(a.attributes.finishDate));
        currentIteration = dated[0] || null;
      }

      if (currentIteration?.id) {
        if (bdBadge) bdBadge.textContent = currentIteration.name || 'Current Sprint';
        const iterItemsRes = await this.fetchApi(`${teamScopePrefix}/_apis/work/teamsettings/iterations/${encodeURIComponent(currentIteration.id)}/workitems?api-version=7.1-preview.1`);
        const sprintIds = (iterItemsRes?.workItemRelations || []).map(r => r.target?.id).filter(Boolean);
        sprintItems = Array.from(new Set(sprintIds)).slice(0, 40);

        // Fallback: match work items directly by IterationPath when team iteration relation list is empty
        if (sprintItems.length === 0 && currentIteration.path) {
          const escPath = String(currentIteration.path).replace(/'/g, "''");
          const iterWiql = await this.fetchApi(`${encodeURIComponent(cleanProject)}/_apis/wit/wiql?$top=40&api-version=7.1`, {
            method: 'POST',
            body: JSON.stringify({ query: `SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project AND [System.IterationPath] = '${escPath}'` })
          });
          sprintItems = (iterWiql?.workItems || []).map(w => w.id).filter(Boolean);
        }
      } else {
        if (bdBadge) bdBadge.textContent = 'No Active Sprint';
      }
    } catch (_) {
      if (bdBadge) bdBadge.textContent = 'Unavailable';
    }

    // 2. Fetch real work item revisions (bounded concurrency) for sprint items + recent project items
    const fullById = new Map((fullWorkItems || []).map(w => [String(w.id), w]));
    const cfdIds = (fullWorkItems || []).slice(0, 35).map(w => w.id).filter(Boolean);
    const allRevIds = Array.from(new Set([...sprintItems, ...cfdIds])).slice(0, 50);
    const revisionsById = {};

    const chunkSize = 8;
    for (let i = 0; i < allRevIds.length; i += chunkSize) {
      const batch = allRevIds.slice(i, i + chunkSize);
      await Promise.all(batch.map(async (id) => {
        try {
          let revRes = await this.fetchApi(`${encodeURIComponent(cleanProject)}/_apis/wit/workitems/${encodeURIComponent(id)}/revisions?$top=100&api-version=7.1`);
          if (!revRes?.value) {
            revRes = await this.fetchApi(`_apis/wit/workitems/${encodeURIComponent(id)}/revisions?$top=100&api-version=6.0`);
          }
          if (Array.isArray(revRes?.value) && revRes.value.length > 0) {
            revisionsById[id] = revRes.value;
          } else if (fullById.has(String(id))) {
            const wi = fullById.get(String(id));
            if (wi?.fields) {
              revisionsById[id] = [{ fields: wi.fields }];
            }
          }
        } catch (_) { }
      }));
    }

    // 3. Compute & Render Sprint Burndown
    const sprintWithRevs = sprintItems
      .filter(id => Array.isArray(revisionsById[id]) && revisionsById[id].length > 0)
      .map(id => ({ id, revisions: revisionsById[id] }));

    const bdResult = currentIteration?.attributes?.startDate && currentIteration?.attributes?.finishDate
      ? this.computeSprintBurndownSeries({
        startDate: currentIteration.attributes.startDate,
        finishDate: currentIteration.attributes.finishDate,
        itemsWithRevisions: sprintWithRevs
      })
      : { available: false, reason: 'No active sprint with start/finish dates found for this project team.' };

    this.lastBurndownData = bdResult;
    this.renderBurndownChart(bdResult);

    // 4. Compute & Render Cumulative Flow Diagram
    const cfdWithRevs = cfdIds
      .filter(id => Array.isArray(revisionsById[id]) && revisionsById[id].length > 0)
      .map(id => ({ id, revisions: revisionsById[id] }));

    const cfdResult = this.computeCumulativeFlowSeries({
      daysCount,
      itemsWithRevisions: cfdWithRevs
    });
    this.lastCfdData = cfdResult;
    this.renderCfdChart(cfdResult);
  },

  renderBurndownChart(result) {
    const canvas = document.getElementById('azDashBurndownCanvas');
    const notice = document.getElementById('azDashBurndownNotice');
    if (this.burndownChart) {
      this.burndownChart.destroy();
      this.burndownChart = null;
    }
    if (!result || !result.available) {
      if (notice) {
        notice.innerHTML = `<strong>Insufficient / Unavailable Data</strong><span style="font-size:11.5px; color:var(--text-muted); margin-top:4px;">${this.escapeHtml(result?.reason || 'No authentic sprint burndown history available.')}</span>`;
        notice.classList.remove('hidden');
      }
      return;
    }
    if (notice) notice.classList.add('hidden');
    if (!canvas) return;
    const isDark = document.body.classList.contains('theme-dark') || window.HubApp?.currentTheme === 'dark';
    const textColor = isDark ? '#94a3b8' : '#64748b';
    const gridColor = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';

    this.burndownChart = new Chart(canvas.getContext('2d'), {
      type: 'line',
      data: {
        labels: result.labels,
        datasets: [
          {
            label: `Actual (${result.unit})`,
            data: result.actualSeries,
            borderColor: '#0078d4',
            backgroundColor: 'rgba(0, 120, 212, 0.14)',
            fill: true,
            tension: 0.2,
            spanGaps: false
          },
          {
            label: 'Ideal Guideline',
            data: result.idealSeries,
            borderColor: '#64748b',
            borderDash: [5, 5],
            pointRadius: 0,
            fill: false
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { labels: { color: textColor, font: { size: 11 } } } },
        scales: {
          x: { grid: { display: false }, ticks: { color: textColor, font: { size: 10 } } },
          y: { beginAtZero: true, grid: { color: gridColor }, ticks: { color: textColor, font: { size: 10 } } }
        }
      }
    });
  },

  renderCfdChart(result) {
    const canvas = document.getElementById('azDashCfdCanvas');
    const notice = document.getElementById('azDashCfdNotice');
    if (this.cfdChart) {
      this.cfdChart.destroy();
      this.cfdChart = null;
    }
    if (!result || !result.available) {
      if (notice) {
        notice.innerHTML = `<strong>Insufficient / Unavailable Data</strong><span style="font-size:11.5px; color:var(--text-muted); margin-top:4px;">${this.escapeHtml(result?.reason || 'No authentic work item state history available.')}</span>`;
        notice.classList.remove('hidden');
      }
      return;
    }
    if (notice) notice.classList.add('hidden');
    if (!canvas) return;
    const isDark = document.body.classList.contains('theme-dark') || window.HubApp?.currentTheme === 'dark';
    const textColor = isDark ? '#94a3b8' : '#64748b';
    const gridColor = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';

    this.cfdChart = new Chart(canvas.getContext('2d'), {
      type: 'line',
      data: {
        labels: result.labels,
        datasets: [
          { label: 'Closed', data: result.series.closed, borderColor: '#107c10', backgroundColor: 'rgba(16, 124, 16, 0.35)', fill: true, stack: 'cfd' },
          { label: 'In Testing', data: result.series.testing, borderColor: '#eab308', backgroundColor: 'rgba(234, 179, 8, 0.35)', fill: true, stack: 'cfd' },
          { label: 'Active', data: result.series.active, borderColor: '#0078d4', backgroundColor: 'rgba(0, 120, 212, 0.35)', fill: true, stack: 'cfd' },
          { label: 'New', data: result.series.new, borderColor: '#0284c7', backgroundColor: 'rgba(2, 132, 199, 0.25)', fill: true, stack: 'cfd' }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { labels: { color: textColor, font: { size: 11 } } } },
        scales: {
          x: { grid: { display: false }, ticks: { color: textColor, font: { size: 10 } } },
          y: { stacked: true, beginAtZero: true, grid: { color: gridColor }, ticks: { color: textColor, font: { size: 10 }, precision: 0 } }
        }
      }
    });
  },

  renderServiceHitsOverview(projectName) {
    const tracker = window.AzdoSecurity?.ServiceHitTracker;
    const flowEl = document.getElementById('azDashServiceFlowContainer');
    const badgeEl = document.getElementById('dashServiceHitsTotalBadge');
    const tbody = document.getElementById('azDashServiceHitsTableBody');
    const canvas = document.getElementById('azDashServiceHitsCanvas');
    if (!tracker || (!flowEl && !badgeEl && !tbody && !canvas)) return;

    const scopeMode = document.getElementById('dashServiceHitsScopeSelect')?.value || this.serviceHitsScope || 'project';
    this.serviceHitsScope = scopeMode;

    const targetProj = scopeMode === 'all' ? '__ALL__' : (projectName || this.currentProject || '');
    if (!targetProj && scopeMode === 'project') {
      if (badgeEl) badgeEl.textContent = `App Opens: ${tracker.getStats().appVisits} · 0 Hits`;
      if (flowEl) {
        flowEl.innerHTML = `<div class="az-empty-dash-state" style="padding:18px 0; width:100%;"><div style="font-size:12px; color:var(--text-muted);">Select a project to inspect live App Service request flow.</div></div>`;
      }
      if (tbody) {
        tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; padding:18px; color:var(--text-muted);">Select a project to inspect project-wise service hits.</td></tr>`;
      }
      if (this.serviceHitsChart) {
        this.serviceHitsChart.destroy();
        this.serviceHitsChart = null;
      }
      return;
    }

    const breakdown = tracker.getProjectBreakdown(targetProj);
    const orderedCatalog = [
      'Pipelines & Builds',
      'Release Management',
      'Repositories & Git',
      'Boards & Work Items',
      'Agent Pools & Infra',
      'Service Connections',
      'Security & Identities',
      'Advanced Security',
      'Core & Org APIs'
    ];
    const svcLookup = new Map(breakdown.services.map(s => [s.name, s]));
    const allServices = orderedCatalog.map(name => svcLookup.get(name) || { name, hits: 0, sessionHits: 0, sharePct: 0 });
    breakdown.services.forEach(s => {
      if (!orderedCatalog.includes(s.name)) allServices.push(s);
    });

    if (badgeEl) {
      badgeEl.textContent = `App Opens: ${breakdown.appVisits} · ${breakdown.totalHits.toLocaleString()} API Hits (${breakdown.cacheHits.toLocaleString()} cached)`;
    }

    if (flowEl) {
      const nodeColors = {
        'Pipelines & Builds': '#0078d4',
        'Release Management': '#107c10',
        'Repositories & Git': '#7c3aed',
        'Boards & Work Items': '#0284c7',
        'Agent Pools & Infra': '#ea580c',
        'Service Connections': '#0891b2',
        'Security & Identities': '#6d28d9',
        'Advanced Security': '#d13438',
        'Core & Org APIs': '#64748b'
      };
      const branchesHtml = allServices.map(s => {
        const isIdle = s.hits === 0;
        const barColor = nodeColors[s.name] || '#0078d4';
        const pct = Math.min(100, s.sharePct || 0);
        return `
          <div class="az-flow-service-node ${isIdle ? 'idle-node' : ''}" style="border-left-color:${isIdle ? 'var(--azure-border-light)' : barColor};">
            <div class="az-flow-svc-top">
              <span class="az-flow-svc-name" title="${this.escapeHtml(s.name)}">${this.escapeHtml(s.name)}</span>
              <span class="az-flow-svc-count">${s.hits.toLocaleString()}</span>
            </div>
            <div class="az-flow-svc-bar-bg">
              <div class="az-flow-svc-bar-fill" style="width:${pct}%; background:${barColor};"></div>
            </div>
            <div class="az-flow-svc-meta">
              <span>Session: ${s.sessionHits.toLocaleString()}</span>
              <span>${pct.toFixed(1)}% share</span>
            </div>
          </div>
        `;
      }).join('');

      flowEl.innerHTML = `
        <div class="az-flow-hub-col">
          <div class="az-flow-hub-card">
            <div class="az-flow-hub-label">App Entry</div>
            <div class="az-flow-hub-val">${breakdown.appVisits.toLocaleString()} Opens</div>
            <div class="az-flow-hub-sub">Browser launches</div>
          </div>
          <div class="az-flow-arrow" aria-hidden="true">➔</div>
          <div class="az-flow-hub-card project-node">
            <div class="az-flow-hub-label">Project Scope</div>
            <div class="az-flow-hub-val" title="${this.escapeHtml(breakdown.scope)}">${this.escapeHtml(breakdown.scope)}</div>
            <div class="az-flow-hub-sub">${breakdown.totalHits.toLocaleString()} live · ${breakdown.cacheHits.toLocaleString()} cached</div>
          </div>
          <div class="az-flow-arrow" aria-hidden="true">➔</div>
        </div>
        <div class="az-flow-branches-grid">
          ${branchesHtml}
        </div>
      `;
    }

    if (tbody) {
      if (!breakdown.projectsSummary.length) {
        tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; padding:18px; color:var(--text-muted);">No project hits recorded yet.</td></tr>`;
      } else {
        tbody.innerHTML = breakdown.projectsSummary.map(row => {
          const isCurrent = row.project === (projectName || this.currentProject);
          return `
            <tr style="${isCurrent ? 'background:rgba(0,120,212,0.06); font-weight:600;' : ''}">
              <td>${this.escapeHtml(row.project)} ${isCurrent ? '<span class="badge badge-blue" style="font-size:9.5px; margin-left:4px;">Active</span>' : ''}</td>
              <td><strong>${row.totalHits.toLocaleString()}</strong> <span style="font-size:10.5px; color:var(--text-muted);">(${row.sessionHits} sess)</span></td>
              <td>${row.cacheHits.toLocaleString()}</td>
              <td>${this.escapeHtml(row.topService)}</td>
              <td>${row.lastHitAt ? this.escapeHtml(this.formatRelativeTime(row.lastHitAt)) : '—'}</td>
            </tr>
          `;
        }).join('');
      }
    }

    if (canvas) {
      const ctx = canvas.getContext('2d');
      if (this.serviceHitsChart) {
        this.serviceHitsChart.destroy();
        this.serviceHitsChart = null;
      }
      const isDark = document.body.classList.contains('theme-dark') || window.HubApp?.currentTheme === 'dark';
      const textColor = isDark ? '#94a3b8' : '#64748b';
      const gridColor = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';
      const activeSvcs = allServices.filter(s => s.hits > 0);
      const chartList = activeSvcs.length ? activeSvcs : allServices.slice(0, 6);

      this.serviceHitsChart = new Chart(ctx, {
        type: 'bar',
        data: {
          labels: chartList.map(s => s.name.split(' & ')[0]),
          datasets: [{
            label: 'API Service Hits',
            data: chartList.map(s => s.hits),
            backgroundColor: ['#0078d4', '#107c10', '#7c3aed', '#0284c7', '#ea580c', '#0891b2', '#6d28d9', '#d13438', '#64748b']
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { display: false } },
          scales: {
            x: { grid: { display: false }, ticks: { color: textColor, font: { size: 10 } } },
            y: { beginAtZero: true, grid: { color: gridColor }, ticks: { color: textColor, font: { size: 10 }, precision: 0 } }
          }
        }
      });
    }
  },

  // Visual 1: Render Pipeline Health Chart (Chart.js Doughnut)
  renderPipelineHealthChart(passed, failed, running) {
    const canvas = document.getElementById('azDashPipelineHealthCanvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (this.pipelineHealthChart) this.pipelineHealthChart.destroy();

    // Update legend numbers
    const lPassed = document.getElementById('azLegendPipePassed');
    if (lPassed) lPassed.textContent = passed.toLocaleString();
    const lFailed = document.getElementById('azLegendPipeFailed');
    if (lFailed) lFailed.textContent = failed.toLocaleString();
    const lRunning = document.getElementById('azLegendPipeRunning');
    if (lRunning) lRunning.textContent = running.toLocaleString();

    const isDark = document.body.classList.contains('theme-dark') || window.HubApp?.currentTheme === 'dark';
    const total = passed + failed + running;

    const dataValues = total > 0 ? [passed, failed, running] : [1];
    const bgColors = total > 0
      ? ['#107c10', '#d13438', '#0078d4']
      : [isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.08)'];

    this.pipelineHealthChart = new Chart(ctx, {
      type: 'doughnut',
      data: {
        labels: total > 0 ? ['Passed', 'Failed', 'In-Progress'] : ['No Runs'],
        datasets: [{
          data: dataValues,
          backgroundColor: bgColors,
          borderWidth: 2,
          borderColor: isDark ? '#1e293b' : '#ffffff',
          hoverOffset: 6
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '72%',
        plugins: {
          legend: { display: false },
          tooltip: {
            enabled: total > 0,
            backgroundColor: isDark ? '#0f172a' : '#1e293b',
            titleColor: '#ffffff',
            bodyColor: '#e2e8f0',
            padding: 10,
            callbacks: {
              label: (context) => {
                const val = context.parsed || 0;
                const pct = total > 0 ? Math.round((val / total) * 100) : 0;
                return ` ${context.label}: ${val} runs (${pct}%)`;
              }
            }
          }
        }
      }
    });
  },

  // Visual 2: Render Work Item Status Distribution (Chart.js Bar Chart)
  renderWorkItemDistribution(data) {
    const canvas = document.getElementById('azDashWorkItemDistCanvas');
    const notice = document.getElementById('azDashWorkItemDistNotice');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (this.workItemDistChart) {
      this.workItemDistChart.destroy();
      this.workItemDistChart = null;
    }

    // Update legend numbers
    const lNew = document.getElementById('azLegendWiNew');
    if (lNew) lNew.textContent = (data.newCount || 0).toLocaleString();
    const lActive = document.getElementById('azLegendWiActive');
    if (lActive) lActive.textContent = (data.activeCount || 0).toLocaleString();
    const lTesting = document.getElementById('azLegendWiTesting');
    if (lTesting) lTesting.textContent = (data.testingCount || 0).toLocaleString();
    const lClosed = document.getElementById('azLegendWiClosed');
    if (lClosed) lClosed.textContent = (data.closedCount || 0).toLocaleString();

    const tBadge = document.getElementById('dashWorkItemTotalCountBadge');
    if (tBadge) tBadge.textContent = data.unavailable ? 'Unavailable' : `${(data.totalScope || 0).toLocaleString()} Total`;

    if (data.unavailable || (data.totalScope || 0) === 0) {
      if (notice) {
        notice.innerHTML = data.unavailable
          ? `<strong>Unavailable Data</strong><span style="font-size:11.5px; color:var(--text-muted); margin-top:4px;">Work Items query requires <code>vso.work</code> permission or Azure Boards enabled.</span>`
          : `<strong>No Work Items Found</strong><span style="font-size:11.5px; color:var(--text-muted); margin-top:4px;">This Azure DevOps project currently contains 0 Boards work items.</span>`;
        notice.classList.remove('hidden');
      }
      return;
    }
    if (notice) notice.classList.add('hidden');

    const isDark = document.body.classList.contains('theme-dark') || window.HubApp?.currentTheme === 'dark';
    const textColor = isDark ? '#94a3b8' : '#64748b';
    const gridColor = isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(0, 0, 0, 0.06)';

    this.workItemDistChart = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: ['New', 'Active', 'In Testing', 'Closed'],
        datasets: [{
          label: 'Items',
          data: [data.newCount || 0, data.activeCount || 0, data.testingCount || 0, data.closedCount || 0],
          backgroundColor: [
            'rgba(2, 132, 199, 0.85)',
            'rgba(0, 120, 212, 0.85)',
            'rgba(234, 179, 8, 0.85)',
            'rgba(16, 124, 16, 0.85)'
          ],
          borderColor: ['#0284c7', '#0078d4', '#eab308', '#107c10'],
          borderWidth: 1,
          borderRadius: 4
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: isDark ? '#0f172a' : '#1e293b',
            titleColor: '#ffffff',
            bodyColor: '#e2e8f0',
            padding: 10
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: textColor, font: { size: 11, weight: '600' } }
          },
          y: {
            grid: { color: gridColor },
            ticks: { color: textColor, font: { size: 10 }, precision: 0 },
            beginAtZero: true
          }
        }
      }
    });
  },

  updatePipelineMonthlyView() {
    if (this.lastPipelineHealth) {
      this.renderPipelineHealthChart(
        this.lastPipelineHealth.passed,
        this.lastPipelineHealth.failed,
        this.lastPipelineHealth.running
      );
    }
    if (this.lastWorkItemDist) {
      this.renderWorkItemDistribution(this.lastWorkItemDist);
    }
    if (this.lastBurndownData) {
      this.renderBurndownChart(this.lastBurndownData);
    }
    if (this.lastCfdData) {
      this.renderCfdChart(this.lastCfdData);
    }
  },

  // Visual 3: Render Open PR Review Status Table
  renderOpenPrTable(prs) {
    const container = document.getElementById('azDashOpenPrContainer');
    if (!container) return;

    if (!prs || prs.length === 0) {
      container.innerHTML = `
        <div class="az-empty-dash-state" style="padding:28px 0;">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" style="color:#107c10;">
            <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>
            <polyline points="22 4 12 14.01 9 11.01"></polyline>
          </svg>
          <div style="font-weight:600; margin-top:8px;">All Pull Requests Reviewed</div>
          <div style="font-size:11px; color:var(--text-muted); margin-top:3px;">No open pull requests awaiting review in this project.</div>
        </div>
      `;
      return;
    }

    const self = this;
    const html = `
      <table class="az-dash-pr-table">
        <thead>
          <tr>
            <th style="width:70px;">PR ID</th>
            <th>Title &amp; Target</th>
            <th>Repository</th>
            <th>Author</th>
            <th>Review Status</th>
            <th style="text-align:right;">Age</th>
          </tr>
        </thead>
        <tbody>
          ${prs.map(pr => {
      const rawTitle = pr.title || 'Untitled Pull Request';
      const title = self.escapeHtml(rawTitle);
      const targetBranch = self.escapeHtml((pr.targetRefName || '').replace('refs/heads/', ''));
      const sourceBranch = self.escapeHtml((pr.sourceRefName || '').replace('refs/heads/', ''));
      const repoName = self.escapeHtml(pr.repository?.name || 'Repository');
      const rawAuthor = pr.createdBy?.displayName || 'Author';
      const authorName = self.escapeHtml(rawAuthor);
      const initials = self.escapeHtml((rawAuthor.split(' ').map(n => n[0]).join('') || 'PR').substring(0, 2).toUpperCase());
      const relAge = self.escapeHtml(self.formatRelativeTime(pr.creationDate));
      const fallbackUrl = `https://dev.azure.com/${encodeURIComponent(self.currentOrg)}/${encodeURIComponent(self.currentProject)}/_git/${encodeURIComponent(pr.repository?.name || '')}/pullrequest/${encodeURIComponent(pr.pullRequestId)}`;
      const prUrl = window.AzdoSecurity ? window.AzdoSecurity.sanitizeUrl(pr._links?.web?.href || fallbackUrl, fallbackUrl) : fallbackUrl;

      // Votes status summary
      const reviewers = pr.reviewers || [];
      const approvedCount = reviewers.filter(r => r.vote > 0).length;
      const waitingCount = reviewers.filter(r => r.vote === 0).length;
      const rejectedCount = reviewers.filter(r => r.vote < 0).length;

      let statusBadge = '<span class="az-kpi-chip chip-blue">Under Review</span>';
      if (rejectedCount > 0) statusBadge = '<span class="az-kpi-chip chip-red">Changes Requested</span>';
      else if (approvedCount > 0) statusBadge = `<span class="az-kpi-chip chip-green">✓ ${approvedCount} Approved</span>`;
      else if (waitingCount > 0) statusBadge = `<span class="az-kpi-chip chip-purple">${waitingCount} Reviewer${waitingCount > 1 ? 's' : ''}</span>`;

      return `
              <tr>
                <td><strong style="color:var(--azure-blue);">#${self.escapeHtml(pr.pullRequestId)}</strong></td>
                <td>
                  <a href="${self.escapeHtml(prUrl)}" target="_blank" rel="noopener noreferrer" class="az-pr-title-link">${title}</a>
                  <div class="az-pr-branch-tag">${sourceBranch} → ${targetBranch}</div>
                </td>
                <td><span class="az-pr-repo-badge">${repoName}</span></td>
                <td>
                  <div class="az-pr-author-cell">
                    <span class="az-pr-avatar">${initials}</span>
                    <span>${authorName}</span>
                  </div>
                </td>
                <td>${statusBadge}</td>
                <td style="text-align:right; font-size:11px; color:var(--text-muted);">${relAge}</td>
              </tr>
            `;
    }).join('')}
        </tbody>
      </table>
    `;

    container.innerHTML = html;
  },

  // Visual 4: Render Recent Activity Stream
  renderRecentActivity(activities) {
    const container = document.getElementById('azDashRecentActivityList');
    if (!container) return;

    if (!activities || activities.length === 0) {
      container.innerHTML = `
        <div class="az-empty-dash-state" style="padding:24px 0;">
          <div style="font-size:11px; color:var(--text-muted);">No recent project activity recorded.</div>
        </div>
      `;
      return;
    }

    const self = this;
    const html = `
      <div class="az-activity-feed">
        ${activities.map(act => {
      const type = act.type || 'commit';
      const iconClass = type === 'build' ? 'act-build' : (type === 'pr' ? 'act-pr' : (type === 'wi' ? 'act-wi' : 'act-commit'));
      const relTime = self.formatRelativeTime(act.date);

      let iconSvg = '';
      if (type === 'build') {
        iconSvg = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polygon points="5 3 19 12 5 21 5 3"></polygon></svg>';
      } else if (type === 'pr') {
        iconSvg = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="18" cy="18" r="3"></circle><circle cx="6" cy="6" r="3"></circle><path d="M13 6h3a2 2 0 0 1 2 2v7"></path><line x1="6" y1="9" x2="6" y2="21"></line></svg>';
      } else if (type === 'wi') {
        iconSvg = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><line x1="9" y1="9" x2="15" y2="9"></line></svg>';
      } else {
        iconSvg = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="4"></circle><line x1="1.05" y1="12" x2="7" y2="12"></line><line x1="17.01" y1="12" x2="22.96" y2="12"></line></svg>';
      }

      return `
            <div class="az-act-item">
              <div class="az-act-icon-box ${iconClass}">
                ${iconSvg}
              </div>
              <div class="az-act-desc">
                <div style="font-weight:600; color:var(--text-main);">${self.escapeHtml(act.title)}</div>
                <div style="font-size:10.5px; color:var(--text-muted); margin-top:1px;">
                  <span>${self.escapeHtml(act.author)}</span>
                  ${act.meta ? ` • <span style="color:var(--azure-blue); font-weight:500;">${self.escapeHtml(act.meta)}</span>` : ''}
                </div>
                <div class="az-act-time">${relTime}</div>
              </div>
            </div>
          `;
    }).join('')}
      </div>
    `;

    container.innerHTML = html;
  },

  // Event Listeners & Interaction Binding
  bindControls() {
    if (this.eventsBound) return;
    this.eventsBound = true;

    // Time Range Selector
    document.getElementById('dashTimeRangeSelect')?.addEventListener('change', (e) => {
      this.currentTimeRange = e.target.value || '7d';
      if (this.currentOrg && this.currentProject && this.getAuthHeader()) {
        this.init(this.currentOrg, this.currentProject, '');
      }
    });

    // Click-to-Navigate Deep Links for 8 Dynamic Summary Cards
    document.getElementById('dashCardProjects')?.addEventListener('click', () => {
      document.getElementById('azDashTeamPicker')?.click();
    });
    document.getElementById('dashCardRepos')?.addEventListener('click', () => {
      if (window.HubApp && typeof window.HubApp.switchView === 'function') {
        window.HubApp.switchView('repositories');
      }
    });
    document.getElementById('dashCardPipelines')?.addEventListener('click', () => {
      if (window.HubApp && typeof window.HubApp.switchView === 'function') {
        window.HubApp.switchView('pipelines');
      }
    });
    document.getElementById('dashCardBuilds')?.addEventListener('click', () => {
      if (window.HubApp && typeof window.HubApp.switchView === 'function') {
        window.HubApp.switchView('pipelines');
      }
    });
    document.getElementById('dashCardAgentPools')?.addEventListener('click', () => {
      if (window.HubApp && typeof window.HubApp.switchView === 'function') {
        window.HubApp.switchView('agentpools');
      }
    });
    document.getElementById('dashCardAgents')?.addEventListener('click', () => {
      if (window.HubApp && typeof window.HubApp.switchView === 'function') {
        window.HubApp.switchView('agentpools');
      }
    });
    document.getElementById('dashCardConnections')?.addEventListener('click', () => {
      if (window.HubApp && typeof window.HubApp.switchView === 'function') {
        window.HubApp.switchView('serviceconnections');
      }
    });
    document.getElementById('dashCardWorkItems')?.addEventListener('click', () => {
      if (window.HubApp && typeof window.HubApp.switchView === 'function') {
        window.HubApp.switchView('workitems');
      }
    });

    // Click-to-Navigate Deep Links for Overview KPI Cards
    document.getElementById('kpiCardWorkItems')?.addEventListener('click', () => {
      if (window.HubApp && typeof window.HubApp.switchView === 'function') {
        window.HubApp.switchView('workitems');
      }
    });

    document.getElementById('kpiCardPipelines')?.addEventListener('click', () => {
      if (window.HubApp && typeof window.HubApp.switchView === 'function') {
        window.HubApp.switchView('pipelines');
      }
    });

    document.getElementById('kpiCardReposPrs')?.addEventListener('click', () => {
      if (window.HubApp && typeof window.HubApp.switchView === 'function') {
        window.HubApp.switchView('repositories');
      }
    });

    document.getElementById('kpiCardInfrastructure')?.addEventListener('click', () => {
      if (window.HubApp && typeof window.HubApp.switchView === 'function') {
        window.HubApp.switchView('agentpools');
      }
    });

    // Jump to PRs view button
    document.getElementById('btnDashJumpToPrs')?.addEventListener('click', () => {
      if (window.HubApp && typeof window.HubApp.switchView === 'function') {
        const prFilter = document.getElementById('prRepoFilterSelect');
        if (prFilter) prFilter.value = '-- All Repositories --';
        const prMod = document.getElementById('prRepoSelect');
        if (prMod) prMod.value = '-- All Repositories --';
        window.HubApp.switchView('prs');
      }
    });

    document.getElementById('dashServiceHitsScopeSelect')?.addEventListener('change', (e) => {
      this.serviceHitsScope = e.target.value || 'project';
      this.renderServiceHitsOverview(this.currentProject);
    });

    document.getElementById('btnDashOpenAppServices')?.addEventListener('click', () => {
      if (window.HubApp && typeof window.HubApp.switchView === 'function') {
        window.HubApp.switchView('appservices', true);
      }
    });
  },

  populateProjectPickerMenu() {
    const listEl = document.getElementById('azDashProjectList');
    if (!listEl) return;

    let projects = [];
    if (window.HubApp && Array.isArray(window.HubApp.cachedProjects) && window.HubApp.cachedProjects.length > 0) {
      projects = window.HubApp.cachedProjects;
    } else {
      const selectEl = document.getElementById('projectSelect');
      if (selectEl) {
        Array.from(selectEl.options).forEach(opt => {
          if (opt.value && opt.value !== '') {
            projects.push({ name: opt.text || opt.value, id: opt.value });
          }
        });
      }
    }

    this.cachedProjects = projects;
    this.renderProjectPickerItems(projects);
  },

  renderProjectPickerItems(projects) {
    const listEl = document.getElementById('azDashProjectList');
    if (!listEl) return;

    if (!projects || projects.length === 0) {
      listEl.innerHTML = '<div class="az-dash-project-empty">No authorized projects available for your account.</div>';
      return;
    }

    const self = this;
    const isOrgAdmin = window.HubApp?.isOrgAdmin;
    const scopeHeader = isOrgAdmin
      ? `<div class="az-dash-project-scope-header admin-scope">👑 Organization Admin (${projects.length} Projects)</div>`
      : `<div class="az-dash-project-scope-header user-scope">👤 Assigned Projects (${projects.length})</div>`;

    listEl.innerHTML = scopeHeader + projects.map(p => {
      const pName = typeof p === 'string' ? p : (p.name || p.id);
      const isSelected = pName === self.currentProject;
      return `
        <div class="az-dash-project-item ${isSelected ? 'selected' : ''}" data-project="${self.escapeHtml(pName)}">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <rect x="3" y="3" width="7" height="7"></rect>
            <rect x="14" y="3" width="7" height="7"></rect>
            <rect x="14" y="14" width="7" height="7"></rect>
            <rect x="3" y="14" width="7" height="7"></rect>
          </svg>
          <span style="flex:1;">${self.escapeHtml(pName)}</span>
          ${isSelected ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#0078d4" stroke-width="2.5"><polyline points="20 6 9 17 4 12"></polyline></svg>' : ''}
        </div>
      `;
    }).join('');

    listEl.querySelectorAll('.az-dash-project-item').forEach(item => {
      item.addEventListener('click', () => {
        const proj = item.dataset.project;
        if (!proj) return;
        document.getElementById('azDashProjectMenu')?.classList.add('hidden');

        // Sync with top bar select if present
        const topSelect = document.getElementById('projectSelect');
        if (topSelect) {
          topSelect.value = proj;
        }

        if (window.HubApp && typeof window.HubApp.handleProjectChange === 'function') {
          window.HubApp.handleProjectChange(proj);
        } else {
          self.init(self.currentOrg, proj, self.currentPat);
        }
      });
    });
  },

  filterProjectPickerMenu(query) {
    const q = (query || '').toLowerCase().trim();
    const filtered = (this.cachedProjects || []).filter(p => {
      const name = (typeof p === 'string' ? p : (p.name || p.id || '')).toLowerCase();
      return name.includes(q);
    });
    this.renderProjectPickerItems(filtered);
  }
};
