// Azure DevOps Intelligence Hub - Master Controller & Blade Engine
window.BladeController = {
  currentData: null,
  activeTab: 'overview',
  tabRenderers: {},

  init() {
    const backdrop = document.getElementById('bladeBackdrop');
    const panel = document.getElementById('azureBladePanel');
    const closeBtn = document.getElementById('btnBladeClose');

    backdrop?.addEventListener('click', () => this.closeBlade());
    closeBtn?.addEventListener('click', () => this.closeBlade());

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && panel?.classList.contains('active')) {
        this.closeBlade();
      }
    });

    // Tab buttons
    document.querySelectorAll('.blade-tab-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const tab = e.currentTarget.dataset.tab;
        this.switchTab(tab);
      });
    });

    // Copy JSON Payload (redacted)
    document.getElementById('btnBladeCopyJson')?.addEventListener('click', () => {
      if (this.currentData?.rawData) {
        const safeObj = window.AzdoSecurity
          ? window.AzdoSecurity.redactSensitiveObject(this.currentData.rawData)
          : this.currentData.rawData;
        navigator.clipboard.writeText(JSON.stringify(safeObj, null, 2))
          .then(() => alert('Resource telemetry JSON copied to clipboard (sensitive fields redacted)!'))
          .catch(() => alert('Unable to copy to clipboard.'));
      }
    });

    // Open in Azure DevOps
    document.getElementById('btnBladeOpenAdo')?.addEventListener('click', () => {
      if (this.currentData?.adoUrl) {
        const safeUrl = window.AzdoSecurity
          ? window.AzdoSecurity.sanitizeUrl(this.currentData.adoUrl, '')
          : this.currentData.adoUrl;
        if (safeUrl) {
          window.open(safeUrl, '_blank', 'noopener,noreferrer');
        }
      } else {
        const org = window.HubApp.getOrg();
        if (!org) return;
        const project = document.getElementById('projectSelect')?.value || '';
        const url = project
          ? `https://dev.azure.com/${encodeURIComponent(org)}/${encodeURIComponent(project)}`
          : `https://dev.azure.com/${encodeURIComponent(org)}`;
        window.open(url, '_blank', 'noopener,noreferrer');
      }
    });

    // Open in Azure Portal (for ARM resources / App Services / Databases)
    document.getElementById('btnBladeOpenAzurePortal')?.addEventListener('click', () => {
      if (this.currentData?.azurePortalUrl) {
        const safeUrl = window.AzdoSecurity
          ? window.AzdoSecurity.sanitizeUrl(this.currentData.azurePortalUrl, '')
          : this.currentData.azurePortalUrl;
        if (safeUrl) {
          window.open(safeUrl, '_blank', 'noopener,noreferrer');
        }
      }
    });
  },

  openBlade(config) {
    const safeRaw = config.rawData && window.AzdoSecurity
      ? window.AzdoSecurity.redactSensitiveObject(config.rawData)
      : config.rawData;
    const safeAdoUrl = config.adoUrl && window.AzdoSecurity
      ? window.AzdoSecurity.sanitizeUrl(config.adoUrl, '')
      : config.adoUrl;
    const safeAzurePortalUrl = config.azurePortalUrl && window.AzdoSecurity
      ? window.AzdoSecurity.sanitizeUrl(config.azurePortalUrl, '')
      : config.azurePortalUrl;
    this.currentData = { ...config, rawData: safeRaw, adoUrl: safeAdoUrl, azurePortalUrl: safeAzurePortalUrl };
    this.tabRenderers = config.renderers || {};

    document.getElementById('btnBladeOpenAzurePortal')?.classList.toggle('hidden', !safeAzurePortalUrl);

    const panel = document.getElementById('azureBladePanel');
    const backdrop = document.getElementById('bladeBackdrop');

    // Set Header Data
    document.getElementById('bladeTitle').textContent = config.title || 'Resource Details';
    document.getElementById('bladeSubtitle').textContent = config.subtitle || 'Azure DevOps Telemetry';

    if (config.iconSvg) {
      document.getElementById('bladeTitleIcon').innerHTML = config.iconSvg;
    }

    const crumbProject = document.getElementById('bladeCrumbProject');
    const crumbCategory = document.getElementById('bladeCrumbCategory');
    if (crumbProject) crumbProject.textContent = config.breadcrumbProject || 'Project';
    if (crumbCategory) crumbCategory.textContent = config.breadcrumbResource || 'Resource';

    // Show/Hide Tabs based on config
    const showStages = !!this.tabRenderers.stages;
    const showLogs = !!this.tabRenderers.logs;

    document.getElementById('bladeTabStages')?.classList.toggle('hidden', !showStages);
    document.getElementById('bladeTabLogs')?.classList.toggle('hidden', !showLogs);

    // Set Dynamic Ambient Background Watermark
    const bladeWatermark = document.getElementById('bladeWatermarkBg');
    if (bladeWatermark) {
      const activeView = window.HubApp?.currentView || '';
      const iconMap = {
        dashboard: 'assets/icons/dashboard.png',
        repositories: 'assets/icons/repositories.png',
        policies: 'assets/icons/policies.png',
        prs: 'assets/icons/prs.png',
        pipelines: 'assets/icons/pipelines.png',
        agentpools: 'assets/icons/agentpools.png',
        serviceconnections: 'assets/icons/serviceconnections.png',
        access: 'assets/icons/access.png',
        activity: 'assets/icons/activity.png',
        workitems: 'assets/icons/workitems.png'
      };
      const cat = `${config.breadcrumbResource || ''} ${activeView || ''}`.toLowerCase();
      let iconUrl = iconMap[activeView] || '';
      if (!iconUrl) {
        if (cat.includes('repo') || cat.includes('branch')) iconUrl = iconMap.repositories;
        else if (cat.includes('polic')) iconUrl = iconMap.policies;
        else if (cat.includes('pr') || cat.includes('pull')) iconUrl = iconMap.prs;
        else if (cat.includes('pipe') || cat.includes('build') || cat.includes('run')) iconUrl = iconMap.pipelines;
        else if (cat.includes('access') || cat.includes('security') || cat.includes('permission') || cat.includes('group')) iconUrl = iconMap.access;
        else if (cat.includes('activity') || cat.includes('commit')) iconUrl = iconMap.activity;
        else if (cat.includes('agent') || cat.includes('pool') || cat.includes('queue')) iconUrl = iconMap.agentpools;
        else if (cat.includes('service') || cat.includes('connection')) iconUrl = iconMap.serviceconnections;
        else if (cat.includes('work') || cat.includes('item') || cat.includes('backlog')) iconUrl = iconMap.workitems;
        else if (cat.includes('dash')) iconUrl = iconMap.dashboard;
      }
      if (iconUrl) {
        bladeWatermark.style.backgroundImage = `url('${iconUrl}')`;
        bladeWatermark.style.display = 'block';
      } else {
        bladeWatermark.style.display = 'none';
      }
    }

    this.switchTab('overview');

    backdrop?.classList.add('active');
    panel?.classList.add('active');
    panel?.setAttribute('aria-hidden', 'false');
  },

  closeBlade() {
    const panel = document.getElementById('azureBladePanel');
    const backdrop = document.getElementById('bladeBackdrop');

    panel?.classList.remove('active');
    backdrop?.classList.remove('active');
    panel?.setAttribute('aria-hidden', 'true');
  },

  switchTab(tabId) {
    this.activeTab = tabId;
    document.querySelectorAll('.blade-tab-btn').forEach(b => {
      const isActive = b.dataset.tab === tabId;
      b.classList.toggle('active', isActive);
      b.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });

    const body = document.getElementById('bladeBody');
    if (!body) return;

    if (tabId === 'raw') {
      const safeObj = this.currentData?.rawData && window.AzdoSecurity
        ? window.AzdoSecurity.redactSensitiveObject(this.currentData.rawData)
        : this.currentData?.rawData;
      const jsonStr = safeObj ? JSON.stringify(safeObj, null, 2) : '{\n  "status": "No raw telemetry payload available"\n}';
      body.innerHTML = `
        <div class="blade-section">
          <div class="blade-section-title">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="16 18 22 12 16 6"></polyline><polyline points="8 6 2 12 8 18"></polyline></svg>
            Raw Azure Resource JSON
          </div>
          <div class="log-console-wrapper">
            <div class="log-console-header">
              <span>application/json</span>
              <span>UTF-8</span>
            </div>
            <pre class="log-console-content">${this.escapeHtml(jsonStr)}</pre>
          </div>
        </div>
      `;
      return;
    }

    if (this.tabRenderers[tabId]) {
      const rendered = this.tabRenderers[tabId]();
      if (rendered && typeof rendered.then === 'function') {
        body.innerHTML = '<div class="blade-section"><p class="text-muted" style="font-size:12.5px;">Loading diagnostics telemetry...</p></div>';
        Promise.resolve(rendered).then((html) => {
          if (this.activeTab === tabId) body.innerHTML = html;
        }).catch((err) => {
          if (this.activeTab === tabId) {
            body.innerHTML = `<div class="blade-section"><p class="text-muted" style="font-size:12.5px;">Unable to load telemetry: ${this.escapeHtml(err?.message || 'Error')}</p></div>`;
          }
        });
      } else {
        body.innerHTML = rendered;
      }
    } else {
      body.innerHTML = `
        <div class="blade-section">
          <p class="text-muted" style="font-size:13px;">No telemetry content available for tab "${this.escapeHtml(tabId)}".</p>
        </div>
      `;
    }
  },

  escapeHtml(str) {
    return window.AzdoSecurity ? window.AzdoSecurity.escapeHtml(str) : String(str ?? '');
  }
};

// Main Hub Application
window.HubApp = {
  chart: null,
  cachedRepos: [],
  cachedProjects: [],
  currentUser: null,
  isOrgAdmin: false,
  chartType: 'bar',
  currentTheme: 'light',
  currentView: 'dashboard',
  currentData: { labels: [], values: [], label: '' },

  viewConfigs: {
    dashboard: {
      title: 'Executive Intelligence Hub',
      subtitle: 'Unified repository matrix, branch policies, CI/CD telemetry and security analysis',
      cardTitle: 'Telemetry & Insights Overview',
      path: '/dev.azure.com/overview',
      substepId: null
    },
    executive: {
      title: 'Executive Intelligence & DORA Metrics',
      subtitle: 'Organization and project-level delivery velocity, reliability, governance & documented formulas',
      cardTitle: 'Executive KPIs & Trends',
      path: '/dev.azure.com/executive',
      substepId: null
    },
    devsecops: {
      title: 'DevSecOps Security & Posture Intelligence',
      subtitle: 'Branch protection, service connection risks, secret/dependency/SAST/container/IaC findings & remediation',
      cardTitle: 'DevSecOps Posture & Findings',
      path: '/dev.azure.com/devsecops',
      substepId: null
    },
    repositories: {
      title: 'Repositories & Active Branch Matrix',
      subtitle: 'Inspect Git repositories, active branches, commit recency, and branch health flags',
      cardTitle: 'Repositories & Branches',
      path: '/dev.azure.com/repositories',
      substepId: 'substepRepo'
    },
    policies: {
      title: 'Branch Policy Enforcement & Governance',
      subtitle: 'Review branch protection rules, required reviewers, and automated build gates',
      cardTitle: 'Policy Enforcement Rules',
      path: '/dev.azure.com/policies',
      substepId: 'substepPolicies'
    },
    prs: {
      title: 'Pull Requests Matrix',
      subtitle: 'Monitor active, completed, and abandoned pull requests across all repositories',
      cardTitle: 'Pull Requests',
      path: '/dev.azure.com/pullrequests',
      substepId: 'substepPrs'
    },
    pipelines: {
      title: 'Pipeline Builds & Release Deployment Matrix',
      subtitle: 'Inspect CI/CD pipeline runs, linked release environments, and gate statuses',
      cardTitle: 'Build & Release Runs',
      path: '/dev.azure.com/pipelines',
      substepId: 'substepPipelines'
    },
    agentpools: {
      title: 'Project Agent Pools & Queues',
      subtitle: 'Audit Microsoft-hosted and self-hosted private compute pools',
      cardTitle: 'Agent Pools & Queues',
      path: '/dev.azure.com/agentpools',
      substepId: 'substepAgentPools'
    },
    serviceconnections: {
      title: 'Service Connections & Cloud Endpoints',
      subtitle: 'Inspect cloud endpoint authorizations, service principals, and ARM scopes',
      cardTitle: 'Service Connections',
      path: '/dev.azure.com/serviceconnections',
      substepId: 'substepServiceConnections'
    },
    access: {
      title: 'Project Security Groups, Roles & Member Permissions',
      subtitle: 'Inspect security identities, explicit roles, and group memberships',
      cardTitle: 'Security Groups & Permissions',
      path: '/dev.azure.com/security',
      substepId: 'substepAccess'
    },
    activity: {
      title: 'User Activity & Commit History',
      subtitle: 'Track commit activity, timeline frequency, and code contribution',
      cardTitle: 'Commit History & Changes',
      path: '/dev.azure.com/activity',
      substepId: 'substepActivity'
    },
    workitems: {
      title: 'Active Work Items & Backlog Status',
      subtitle: 'Inspect agile backlog items, assigned bugs, and sprint status',
      cardTitle: 'Work Items & Backlog',
      path: '/dev.azure.com/workitems',
      substepId: 'substepWorkItems'
    },
    appservices: {
      title: 'Project-Wise Azure App Services, Databases & Hit Analytics',
      subtitle: 'Inspect API & UI App Services, Databases, Azure Regions, Environments & Azure Monitor request hits',
      cardTitle: 'Azure App Services & Databases',
      path: '/dev.azure.com/appservices',
      substepId: null
    }
  },

  autoRefreshTimerId: null,
  autoRefreshIntervalMs: 0,
  autoRefreshInFlight: false,
  pendingPkceRequest: null,

  init() {
    window.PipelinesModule = window.PipelineModule;
    window.WorkItemsModule = window.WorkItemModule;
    window.AgentPoolsModule = window.AgentPoolModule;

    window.BladeController.init();
    this.initTheme();
    this.bindEvents();
    this.bindProjectPickerEvents();
    this.applyDashboardWidgetPrefs();
    this.enableTableSorting();
    this.initResponsiveLayout();
    this.initServiceHitTracking();
    window.AppServicesModule?.initEvents?.();
    this.goToScreen(1);

    if (window.AzdoSecurity?.AuthManager) {
      window.AzdoSecurity.AuthManager.scrubLegacyPersistentSecrets();
      window.AzdoSecurity.AuthManager.onSessionExpire(() => {
        this.logout();
        this.showModal('Your session timed out due to inactivity. Please re-authenticate.');
      });
    }

    // Restore ONLY non-secret organization slug (never restore or store PATs)
    const savedOrg = localStorage.getItem('ado_org');
    if (savedOrg) {
      const chk = document.getElementById('chkRememberCreds');
      if (chk) chk.checked = true;
      const org = document.getElementById('targetOrg');
      if (org) org.value = window.AzdoSecurity ? window.AzdoSecurity.sanitizeOrgSlug(savedOrg) : savedOrg;
      this.updateOrgPath();
    }

    // Initialize Azure DevOps Extension SDK context (host org, project, theme & embedded auth)
    const startExtensionHost = async () => {
      try {
        const hostCtx = window.AzdoExtensionAdapter
          ? await window.AzdoExtensionAdapter.initExtensionContext((hostTheme) => {
            if (hostTheme) this.setTheme(hostTheme);
          })
          : null;
        if (window.AzdoSecurity?.AuthManager) {
          const sdkSession = await window.AzdoSecurity.AuthManager.tryExtensionHostAuth();
          if (sdkSession && sdkSession.org) {
            document.getElementById('sdkAuthNotice')?.classList.remove('hidden');
            const orgInput = document.getElementById('targetOrg');
            if (orgInput) orgInput.value = sdkSession.org;
            this.updateOrgPath();
            await this.connectAndGoToStep3({
              useActiveSession: true,
              hostProject: hostCtx?.project || ''
            });
          }
        }
      } catch (_) { }
    };
    startExtensionHost();
    this.handleEntraPkceCallback();
  },

  initResponsiveLayout() {
    this.userCollapsedDesktop = false;
    this.wasCompactViewport = window.innerWidth <= 960;
    const self = this;

    this.syncResponsiveSidebar(true);

    window.addEventListener('resize', () => {
      const isCompact = window.innerWidth <= 960;
      if (isCompact !== self.wasCompactViewport) {
        self.wasCompactViewport = isCompact;
        self.syncResponsiveSidebar(true);
      }
    });

    document.addEventListener('click', (e) => {
      if (window.innerWidth > 960) return;
      const layout = document.getElementById('appLayout');
      const sidebar = document.getElementById('portalSidebar');
      const toggleBtn = document.getElementById('btnToggleSidebar');
      if (!layout || layout.classList.contains('sidebar-collapsed')) return;
      if (sidebar?.contains(e.target) || toggleBtn?.contains(e.target)) return;
      self.collapseSidebarForViewport();
    });
  },

  collapseSidebarForViewport() {
    const layout = document.getElementById('appLayout');
    const btn = document.getElementById('btnToggleSidebar');
    layout?.classList.add('sidebar-collapsed');
    if (btn) btn.setAttribute('aria-expanded', 'false');
  },

  syncResponsiveSidebar(forceCollapseMobile = false) {
    const layout = document.getElementById('appLayout');
    const btn = document.getElementById('btnToggleSidebar');
    if (!layout) return;
    if (window.innerWidth <= 960) {
      if (forceCollapseMobile) {
        layout.classList.add('sidebar-collapsed');
        if (btn) btn.setAttribute('aria-expanded', 'false');
      }
    } else if (!this.userCollapsedDesktop) {
      layout.classList.remove('sidebar-collapsed');
      if (btn) btn.setAttribute('aria-expanded', 'true');
    }
  },

  initTheme() {
    const savedTheme = localStorage.getItem('hub_theme') || 'light';
    this.setTheme(savedTheme);

    const themeToggleBtn = document.getElementById('btnThemeToggle');
    themeToggleBtn?.addEventListener('click', () => {
      const nextTheme = this.currentTheme === 'light' ? 'dark' : 'light';
      this.setTheme(nextTheme);
    });
  },

  setTheme(themeName) {
    this.currentTheme = themeName;
    localStorage.setItem('hub_theme', themeName);

    const body = document.body;
    body.classList.remove('theme-light', 'theme-dark');
    body.classList.add(`theme-${themeName}`);

    const iconSpan = document.getElementById('themeToggleIcon');
    const textSpan = document.getElementById('themeToggleText');

    if (themeName === 'dark') {
      if (iconSpan) iconSpan.textContent = '☀️';
      if (textSpan) textSpan.textContent = 'Light Mode';
    } else {
      if (iconSpan) iconSpan.textContent = '🌙';
      if (textSpan) textSpan.textContent = 'Dark Mode';
    }

    // Re-render chart if active
    if (this.currentData.labels.length) {
      this.renderChart(this.currentData.labels, this.currentData.values, this.currentData.label);
    }

    // Re-render dashboard charts if active
    if (window.DashboardModule && window.DashboardModule.updatePipelineMonthlyView) {
      window.DashboardModule.updatePipelineMonthlyView();
    }
  },

  bindEvents() {
    const self = this;

    // Sidebar toggle (collapse / expand)
    document.getElementById('btnToggleSidebar')?.addEventListener('click', () => {
      const layout = document.getElementById('appLayout');
      const collapsed = layout?.classList.toggle('sidebar-collapsed');
      const btn = document.getElementById('btnToggleSidebar');
      if (btn) btn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      if (window.innerWidth > 960) {
        self.userCollapsedDesktop = !!collapsed;
      }
    });

    // Keyboard activation for accessible role="button" elements, Ctrl+K Global Search & Escape modal close
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        if (window.AzdoSecurity?.AuthManager?.isAuthenticated?.()) {
          e.preventDefault();
          self.openGlobalSearch();
        }
        return;
      }
      if (e.key === 'Escape') {
        document.getElementById('feedbackModal')?.classList.add('hidden');
        document.getElementById('dashEditModal')?.classList.add('hidden');
        document.getElementById('validationModal')?.classList.add('hidden');
        document.getElementById('globalSearchModal')?.classList.add('hidden');
        document.getElementById('diagnosticsModal')?.classList.add('hidden');
        const menu = document.getElementById('azDashProjectMenu');
        if (menu && !menu.classList.contains('hidden')) {
          menu.classList.add('hidden');
          document.getElementById('azDashTeamPicker')?.setAttribute('aria-expanded', 'false');
        }
      }
      if ((e.key === 'Enter' || e.key === ' ') && e.target && e.target.getAttribute && e.target.getAttribute('role') === 'button' && e.target.tagName !== 'BUTTON') {
        e.preventDefault();
        e.target.click();
      }
    });

    // Global Search & Client Diagnostics Modals
    document.getElementById('btnGlobalSearch')?.addEventListener('click', () => self.openGlobalSearch());
    document.getElementById('btnGlobalSearchClose')?.addEventListener('click', () => document.getElementById('globalSearchModal')?.classList.add('hidden'));
    document.getElementById('globalSearchInput')?.addEventListener('input', (e) => self.renderGlobalSearchResults(e.target.value));

    document.getElementById('btnOpenDiagnostics')?.addEventListener('click', () => self.openDiagnosticsModal());
    document.getElementById('btnDiagnosticsClose')?.addEventListener('click', () => document.getElementById('diagnosticsModal')?.classList.add('hidden'));
    document.getElementById('btnResetDiagnostics')?.addEventListener('click', () => {
      window.AzdoEnterpriseClient?.resetTelemetry?.();
      if (window.AppServicesModule) window.AppServicesModule.armThrottleCount = 0;
      self.renderDiagnosticsSummary();
    });
    document.getElementById('btnExportDiagnostics')?.addEventListener('click', () => self.exportDiagnosticsJson());
    document.getElementById('btnGenerateEntraPkce')?.addEventListener('click', () => self.generateEntraPkceUrl());

    // Step Navigation
    document.getElementById('btnStartWizard')?.addEventListener('click', () => self.goToScreen(2));
    document.getElementById('btnBackToStep1')?.addEventListener('click', () => self.goToScreen(1));
    document.getElementById('btnSwitchOrg')?.addEventListener('click', () => self.switchOrg());
    document.getElementById('btnTopSwitchOrg')?.addEventListener('click', () => self.switchOrg());
    document.getElementById('btnLogout')?.addEventListener('click', () => self.logout());
    document.getElementById('btnLogoHome')?.addEventListener('click', (e) => {
      e.preventDefault();
      self.goToScreen(1);
    });

    document.getElementById('targetOrg')?.addEventListener('input', () => self.updateOrgPath());
    document.getElementById('authModeSelect')?.addEventListener('change', (e) => {
      const patInput = document.getElementById('targetPat');
      const patLabel = document.getElementById('targetPatLabel');
      const patGroup = document.getElementById('targetPatGroup');
      const pkceGroup = document.getElementById('entraPkceConfigGroup');
      const mode = e.target.value;
      pkceGroup?.classList.toggle('hidden', mode !== 'pkce');
      if (mode === 'bearer') {
        patGroup?.classList.remove('hidden');
        if (patLabel) patLabel.innerHTML = '3. Microsoft Entra ID Bearer Token <span class="req">*</span>';
        if (patInput) patInput.placeholder = 'Paste Entra ID OAuth2 access token (499b84ac-1321-427f-aa17-267ca6975798)';
      } else if (mode === 'pkce') {
        patGroup?.classList.remove('hidden');
        if (patLabel) patLabel.innerHTML = '3. Resulting Entra ID Bearer Token <span class="req">*</span>';
        if (patInput) patInput.placeholder = 'After Entra PKCE authorization code exchange, paste Bearer access token here';
      } else {
        patGroup?.classList.remove('hidden');
        if (patLabel) patLabel.innerHTML = '3. Personal Access Token (PAT) <span class="req">*</span>';
        if (patInput) patInput.placeholder = 'Enter session-only PAT (never saved to localStorage)';
      }
    });
    document.getElementById('btnConnect')?.addEventListener('click', () => self.connectAndGoToStep3());
    document.getElementById('projectSelect')?.addEventListener('change', () => self.handleProjectSelect());
    document.getElementById('btnModalClose')?.addEventListener('click', () => self.closeModal());

    // Sidebar Navigation Links
    document.querySelectorAll('.portal-sidebar .nav-item').forEach(item => {
      item.addEventListener('click', (e) => {
        e.preventDefault();
        const view = e.currentTarget.dataset.view;
        if (view) {
          self.switchView(view);
          if (window.innerWidth <= 960) {
            self.collapseSidebarForViewport();
          }
        }
      });
    });

    // Step 5 Execution Buttons & Enter Key Support
    document.getElementById('btnInspectRepo')?.addEventListener('click', () => self.execRepoInspect('repositories'));
    document.getElementById('btnInspectPolicies')?.addEventListener('click', () => self.execRepoInspect('policies'));
    document.getElementById('btnInspectPrs')?.addEventListener('click', () => self.execRepoInspect('prs'));
    document.getElementById('btnFetchAccess')?.addEventListener('click', () => self.execAccessFetch());
    document.getElementById('targetAccessUserQuery')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') self.execAccessFetch(); });
    document.getElementById('btnFetchActivity')?.addEventListener('click', () => self.execActivityFetch());
    document.getElementById('targetUserQuery')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') self.execActivityFetch(); });
    document.getElementById('btnFetchPipelines')?.addEventListener('click', () => self.execPipelineFetch());
    document.getElementById('btnFetchWorkItems')?.addEventListener('click', () => self.execWorkItemsFetch());
    document.getElementById('legacyTargetWorkItemUser')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') self.execWorkItemsFetch(); });
    document.getElementById('targetWorkItemUser')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') self.execWorkItemsFetch(); });
    document.getElementById('btnFetchAgentPools')?.addEventListener('click', () => self.execAgentPoolsFetch());
    document.getElementById('btnFetchServiceConnections')?.addEventListener('click', () => self.execServiceConnectionsFetch());
    document.getElementById('targetScQuery')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') self.execServiceConnectionsFetch(); });

    // Module Header Refresh Buttons
    document.getElementById('btnRefreshRepos')?.addEventListener('click', () => self.execRepoInspect('repositories'));
    document.getElementById('btnRefreshPolicies')?.addEventListener('click', () => self.execRepoInspect('policies'));
    document.getElementById('btnRefreshPrs')?.addEventListener('click', () => self.execRepoInspect('prs'));
    document.getElementById('btnRefreshPipelines')?.addEventListener('click', () => self.execPipelineFetch());
    document.getElementById('btnRefreshAgentPools')?.addEventListener('click', () => self.execAgentPoolsFetch());
    document.getElementById('btnRefreshServiceConnections')?.addEventListener('click', () => self.execServiceConnectionsFetch());
    document.getElementById('btnRefreshAccess')?.addEventListener('click', () => self.execAccessFetch());
    document.getElementById('btnRefreshActivity')?.addEventListener('click', () => self.execActivityFetch());
    document.getElementById('btnRefreshWorkItems')?.addEventListener('click', () => self.execWorkItemsFetch());
    document.getElementById('btnRefreshExecutive')?.addEventListener('click', () => self.execExecutiveFetch());
    document.getElementById('execScopeSelect')?.addEventListener('change', (e) => {
      const val = e.target.value;
      window.ExecutiveModule?.reset?.();
      if (val && val !== 'org' && val !== 'project') {
        const topSelect = document.getElementById('projectSelect');
        if (topSelect && topSelect.value !== val) {
          topSelect.value = val;
          self.handleProjectSelect();
        }
      }
    });
    document.getElementById('btnExportExecXlsx')?.addEventListener('click', () => window.ExecutiveModule?.exportExecutiveExcel());
    document.getElementById('execDaysSelect')?.addEventListener('change', (e) => {
      document.getElementById('execCustomRangeGroup')?.classList.toggle('hidden', e.target.value !== 'custom');
    });
    document.getElementById('btnRefreshDevSecOps')?.addEventListener('click', () => self.execDevSecOpsFetch());
    document.getElementById('btnExportDevSecOpsXlsx')?.addEventListener('click', () => window.DevSecOpsModule?.exportDevSecOpsExcel?.());
    document.getElementById('secSearchInput')?.addEventListener('input', (e) => window.DevSecOpsModule?.filterAndRender(e.target.value));
    document.getElementById('secSeverityFilter')?.addEventListener('change', (e) => {
      if (window.DevSecOpsModule) {
        window.DevSecOpsModule.severityFilter = e.target.value || 'all';
        window.DevSecOpsModule.filterAndRender();
      }
    });
    document.getElementById('secDomainFilter')?.addEventListener('change', (e) => {
      if (window.DevSecOpsModule) {
        window.DevSecOpsModule.domainFilter = e.target.value || 'all';
        window.DevSecOpsModule.filterAndRender();
      }
    });

    // Module Header Project Dropdowns
    [
      'repoModProjectSelect',
      'policyProjectSelect',
      'prProjectSelect',
      'accessProjectSelect',
      'activityProjectSelect',
      'pipelineProjectSelect',
      'wiProjectSelect',
      'agentPoolProjectSelect',
      'scProjectSelect'
    ].forEach(id => {
      document.getElementById(id)?.addEventListener('change', (e) => {
        const topSelect = document.getElementById('projectSelect');
        if (topSelect && topSelect.value !== e.target.value) {
          topSelect.value = e.target.value;
          self.handleProjectSelect();
        }
      });
    });

    // Module Filters & Instant Search
    document.getElementById('agentPoolSearchInput')?.addEventListener('input', (e) => {
      window.AgentPoolModule?.filterAndRender(e.target.value);
    });
    document.getElementById('agentPoolTypeSelect')?.addEventListener('change', (e) => {
      if (window.AgentPoolModule) {
        window.AgentPoolModule.typeFilter = e.target.value || 'all';
        window.AgentPoolModule.filterAndRender();
      }
    });

    document.getElementById('scSearchInput')?.addEventListener('input', (e) => {
      window.ServiceConnectionModule?.filterAndRender(e.target.value);
    });
    document.getElementById('scTypeSelect')?.addEventListener('change', (e) => {
      window.ServiceConnectionModule?.filterByType(e.target.value || 'all');
    });
    document.getElementById('targetScQuery')?.addEventListener('input', (e) => {
      window.ServiceConnectionModule?.filterAndRender(e.target.value);
    });

    document.getElementById('accessRoleFilter')?.addEventListener('change', (e) => {
      window.AccessModule?.filterByRole(e.target.value);
    });
    document.getElementById('accessSearchInput')?.addEventListener('input', (e) => {
      window.AccessModule?.filterBySearch(e.target.value);
    });
    document.getElementById('activitySearchInput')?.addEventListener('input', (e) => {
      window.ActivityModule?.filterAndRender(e.target.value);
    });

    // Pagination / "See More" Buttons
    document.getElementById('btnMoreRepos')?.addEventListener('click', () => window.RepoModule?.renderBranches(true));
    document.getElementById('btnMorePrs')?.addEventListener('click', () => window.RepoModule?.renderPrs(true));
    document.getElementById('btnMoreAccess')?.addEventListener('click', () => window.AccessModule?.render(true));
    document.getElementById('btnMoreCommits')?.addEventListener('click', () => window.ActivityModule?.renderCommits(true));
    document.getElementById('btnMorePipelines')?.addEventListener('click', () => (window.PipelineModule || window.PipelinesModule)?.render(true));
    document.getElementById('btnMoreWorkItems')?.addEventListener('click', () => (window.WorkItemModule || window.WorkItemsModule)?.render(true));
    document.getElementById('btnMoreAgentPools')?.addEventListener('click', () => (window.AgentPoolModule || window.AgentPoolsModule)?.render(true));
    document.getElementById('btnMoreServiceConnections')?.addEventListener('click', () => window.ServiceConnectionModule?.render(true));

    // Quick Action Bar Buttons in Card Header
    document.getElementById('autoRefreshSelect')?.addEventListener('change', (e) => {
      self.configureAutoRefresh(Number(e.target.value) || 0);
    });
    document.getElementById('btnQuickInspect')?.addEventListener('click', () => {
      self.refreshActiveView();
    });
    document.getElementById('btnOpenAdoPortal')?.addEventListener('click', () => {
      const org = self.getOrg();
      if (!org) return;
      const project = document.getElementById('projectSelect')?.value || '';
      const url = project
        ? `https://dev.azure.com/${encodeURIComponent(org)}/${encodeURIComponent(project)}`
        : `https://dev.azure.com/${encodeURIComponent(org)}`;
      window.open(url, '_blank', 'noopener,noreferrer');
    });

    // Azure DevOps Dashboard Widget Controls & Settings
    document.getElementById('btnRefreshDashboard')?.addEventListener('click', () => {
      window.AzdoEnterpriseClient?.invalidateCache(self.getOrg(), document.getElementById('projectSelect')?.value || null);
      self.execDashboardFetch();
    });
    document.getElementById('btnEditDashboard')?.addEventListener('click', () => self.openDashEditModal());
    document.getElementById('btnDashEditCancel')?.addEventListener('click', () => {
      document.getElementById('dashEditModal')?.classList.add('hidden');
    });
    document.getElementById('btnDashEditReset')?.addEventListener('click', () => self.resetDashboardWidgetPrefs());
    document.getElementById('btnDashEditSave')?.addEventListener('click', () => self.saveDashboardWidgetPrefsFromModal());
    document.getElementById('btnDashSettings')?.addEventListener('click', () => self.openDashSettingsModal());
    document.getElementById('btnDashFullscreen')?.addEventListener('click', () => {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(() => { });
      } else {
        document.exitFullscreen().catch(() => { });
      }
    });

    // API Error Retry Action in Status Banner
    document.getElementById('btnStatusRetry')?.addEventListener('click', () => self.retryLastFailedAction());

    // Feedback Modal Handlers
    document.getElementById('btnOpenFeedback')?.addEventListener('click', () => {
      const statusMsg = document.getElementById('feedbackStatusMsg');
      if (statusMsg) {
        statusMsg.textContent = '';
        statusMsg.classList.add('hidden');
      }
      document.getElementById('feedbackModal')?.classList.remove('hidden');
      document.getElementById('feedbackComment')?.focus();
    });
    document.getElementById('btnFeedbackCancel')?.addEventListener('click', () => {
      document.getElementById('feedbackModal')?.classList.add('hidden');
    });
    document.getElementById('btnFeedbackSubmit')?.addEventListener('click', () => self.submitFeedbackReport());

    // Chart Switchers
    document.querySelectorAll('.btn-chart').forEach(btn => {
      btn.addEventListener('click', (e) => {
        document.querySelectorAll('.btn-chart').forEach(b => b.classList.remove('active'));
        e.currentTarget.classList.add('active');
        self.chartType = e.currentTarget.dataset.chart;
        self.renderChart(self.currentData.labels, self.currentData.values, self.currentData.label);
      });
    });

    // Instant Search filter
    document.getElementById('tableFilterInput')?.addEventListener('input', (e) => {
      const term = e.target.value.toLowerCase();
      document.querySelectorAll('#mainDashboard tbody tr').forEach(r => {
        r.style.display = r.textContent.toLowerCase().includes(term) ? '' : 'none';
      });
    });

    // Exports
    document.getElementById('btnExportCSV')?.addEventListener('click', () => self.exportActiveCSV());
    document.getElementById('btnExportAccessXlsx')?.addEventListener('click', () => self.exportAccessXLSX());
  },

  goToScreen(stepNumber) {
    document.getElementById('screen-step1')?.classList.toggle('hidden', stepNumber !== 1);
    document.getElementById('screen-step2')?.classList.toggle('hidden', stepNumber !== 2);
    document.getElementById('screen-step3')?.classList.toggle('hidden', stepNumber !== 3);

    if (stepNumber !== 3) {
      this.isOrgAdmin = false;
      this.currentUser = null;
      this.cachedProjects = [];
      this.cachedRepos = [];
      if (stepNumber === 1 && window.AzdoSecurity?.AuthManager) {
        window.AzdoSecurity.AuthManager.clearSession('navigated_home');
      }
      if (window.DashboardModule?.reset) {
        window.DashboardModule.reset();
      }
      if (window.ExecutiveModule?.reset) {
        window.ExecutiveModule.reset();
      }
      document.getElementById('kpiContainer')?.classList.add('hidden');

      const projCrumb = document.getElementById('suiteBreadcrumbProject');
      if (projCrumb) projCrumb.textContent = 'Overview';

      const orgCrumb = document.getElementById('suiteBreadcrumbOrg');
      if (orgCrumb) orgCrumb.textContent = 'dev.azure.com';

      const activeLabel = document.getElementById('activeProjectLabel');
      if (activeLabel) activeLabel.textContent = 'Select Project';

      const teamNameEl = document.getElementById('azDashTeamName');
      if (teamNameEl) teamNameEl.textContent = 'Select a Project';

      const activePath = document.getElementById('portalActivePath');
      if (activePath) activePath.textContent = '/dev.azure.com/overview';
    }

    const isStep3 = stepNumber === 3;
    document.getElementById('portalSidebar')?.classList.toggle('hidden', !isStep3);
    document.getElementById('btnToggleSidebar')?.classList.toggle('hidden', !isStep3);
    document.getElementById('btnGlobalSearch')?.classList.toggle('hidden', !isStep3);
    document.getElementById('btnOpenDiagnostics')?.classList.toggle('hidden', !isStep3);
    document.getElementById('btnSwitchOrg')?.classList.toggle('hidden', !isStep3);
    document.getElementById('btnLogout')?.classList.toggle('hidden', !isStep3);
    document.getElementById('suiteEnvBadge')?.classList.toggle('hidden', !isStep3);
    if (!isStep3) {
      this.configureAutoRefresh(0);
    }
    if (isStep3) {
      this.syncResponsiveSidebar(true);
    }

    window.BladeController.closeBlade();
  },

  logout() {
    this.isOrgAdmin = false;
    this.currentUser = null;
    this.cachedProjects = [];
    this.cachedRepos = [];

    if (window.DashboardModule?.reset) {
      window.DashboardModule.reset();
    }
    if (window.ExecutiveModule?.reset) {
      window.ExecutiveModule.reset();
    }

    const select = document.getElementById('projectSelect');
    if (select) {
      select.innerHTML = '<option value="">-- Choose Project --</option>';
      select.disabled = false;
    }

    const connText = document.getElementById('suiteConnectionText');
    if (connText) {
      connText.textContent = 'Not Connected';
    }
    const orgCrumb = document.getElementById('suiteBreadcrumbOrg');
    if (orgCrumb) {
      orgCrumb.textContent = 'dev.azure.com';
    }
    const projCrumb = document.getElementById('suiteBreadcrumbProject');
    if (projCrumb) {
      projCrumb.textContent = 'Overview';
    }
    const activeLabel = document.getElementById('activeProjectLabel');
    if (activeLabel) {
      activeLabel.textContent = 'Select Project';
    }
    const teamNameEl = document.getElementById('azDashTeamName');
    if (teamNameEl) {
      teamNameEl.textContent = 'Select a Project';
    }
    const orgCode = document.getElementById('portalOrgCode');
    if (orgCode) {
      orgCode.textContent = 'dev.azure.com';
    }
    const activePath = document.getElementById('portalActivePath');
    if (activePath) {
      activePath.textContent = '/dev.azure.com/overview';
    }

    const statusBar = document.getElementById('statusBar');
    if (statusBar) {
      statusBar.classList.add('hidden');
    }

    // Reset data and tables
    this.resetDataAndTables();

    // Clear cached telemetry & session so future login/org is isolated
    window.AzdoEnterpriseClient?.invalidateCache();
    if (window.AzdoSecurity?.AuthManager) {
      window.AzdoSecurity.AuthManager.clearSession('logout');
    }
    this.clearAuthInputs();
    this.configureAutoRefresh(0);

    // Redirect to main home page (Azure DevOps Intelligence Hub landing page - Screen 1)
    this.goToScreen(1);
  },

  async refreshActiveView(fromAutoRefresh = false) {
    if (fromAutoRefresh && this.autoRefreshInFlight) return;
    const project = document.getElementById('projectSelect')?.value || '';
    if (fromAutoRefresh) {
      if (this.currentView === 'executive' && !window.ExecutiveModule?.lastReport) return;
      if (['repositories', 'policies', 'prs'].includes(this.currentView)) {
        const scopeIds = {
          repositories: ['repoSelect', 'repoModRepoSelect'],
          policies: ['policyRepoFilterSelect', 'policyRepoSelect'],
          prs: ['prRepoFilterSelect', 'prRepoSelect']
        }[this.currentView];
        const hasRepo = scopeIds.some(id => Boolean(document.getElementById(id)?.value));
        if (!hasRepo) {
          if (!project) return;
          scopeIds.forEach(id => {
            const el = document.getElementById(id);
            if (el) {
              el.value = '-- All Repositories --';
              el.dispatchEvent(new Event('change'));
            }
          });
        }
      } else if (!['appservices', 'executive'].includes(this.currentView) && !project) {
        return;
      }
    }
    this.autoRefreshInFlight = true;
    try {
      window.AzdoEnterpriseClient?.invalidateCache(this.getOrg());
      if (this.currentView === 'pipelines') {
        return await this.execPipelineFetch();
      }
      return await this.triggerActiveInspect();
    } finally {
      this.autoRefreshInFlight = false;
    }
  },

  configureAutoRefresh(intervalMs) {
    if (this.autoRefreshTimerId) {
      clearInterval(this.autoRefreshTimerId);
      this.autoRefreshTimerId = null;
    }
    this.autoRefreshInFlight = false;
    const cleanMs = Number(intervalMs) || 0;
    this.autoRefreshIntervalMs = cleanMs;
    const sel = document.getElementById('autoRefreshSelect');
    if (sel && sel.value !== String(cleanMs)) {
      sel.value = String(cleanMs);
    }
    if (cleanMs >= 10000 && window.AzdoSecurity?.AuthManager?.isAuthenticated?.()) {
      this.autoRefreshTimerId = setInterval(() => {
        if (window.AzdoSecurity?.AuthManager?.isAuthenticated?.() && !document.hidden) {
          this.refreshActiveView(true);
        }
      }, cleanMs);
      const label = cleanMs < 60000
        ? `${Math.round(cleanMs / 1000)} sec`
        : `${Math.round(cleanMs / 60000)} min`;
      this.setStatus(`Auto-refresh enabled (every ${label}).`, 'info');
    }
  },

  openGlobalSearch() {
    const modal = document.getElementById('globalSearchModal');
    const input = document.getElementById('globalSearchInput');
    if (!modal) return;
    modal.classList.remove('hidden');
    if (input) {
      input.value = '';
      this.renderGlobalSearchResults('');
      input.focus();
    }
  },

  renderGlobalSearchResults(query) {
    const container = document.getElementById('globalSearchResults');
    if (!container) return;
    const q = String(query || '').trim().toLowerCase();
    const entries = [];

    (this.cachedProjects || []).forEach(p => {
      entries.push({
        label: p.name,
        category: 'Project',
        meta: 'Switch active project',
        action: () => {
          const sel = document.getElementById('projectSelect');
          if (sel) {
            sel.value = p.name;
            this.handleProjectSelect();
          }
        }
      });
    });

    (window.AppServicesModule?.allResources || []).forEach(r => {
      entries.push({
        label: r.name,
        category: r.resourceType || 'App Service',
        meta: `${r.project} · ${r.environment} · ${r.region}`,
        action: () => {
          this.switchView('appservices', false);
          window.AppServicesModule?.openResourceBlade?.(r);
        }
      });
    });

    (this.cachedRepos || []).forEach(repo => {
      entries.push({
        label: repo.name,
        category: 'Repository',
        meta: repo.defaultBranch || 'Git repository',
        action: () => this.switchView('repositories', false)
      });
    });

    (window.PipelineModule?.runs || []).slice(0, 60).forEach(run => {
      const defName = run.definition?.name || run.pipeline?.name || 'Pipeline';
      const num = run.buildNumber || run.name || `#${run.id || ''}`;
      entries.push({
        label: `${defName} (${num})`,
        category: 'Pipeline Run',
        meta: `${run.result || run.status || 'Run'}`,
        action: () => this.switchView('pipelines', false)
      });
    });

    (window.WorkItemModule?.items || []).slice(0, 80).forEach(wi => {
      entries.push({
        label: `#${wi.id} ${wi.title || ''}`,
        category: wi.type || 'Work Item',
        meta: `${wi.state || ''} ${wi.assignedTo ? '· ' + wi.assignedTo : ''}`,
        action: () => this.switchView('workitems', false)
      });
    });

    const filtered = q
      ? entries.filter(item =>
          item.label.toLowerCase().includes(q) ||
          item.category.toLowerCase().includes(q) ||
          item.meta.toLowerCase().includes(q)
        )
      : entries;

    const top = filtered.slice(0, 20);
    if (!top.length) {
      container.innerHTML = `<div style="font-size:12px; color:var(--text-muted); padding:8px;">No matching loaded items for "${this.escapeHtml(query)}". Load the relevant module first or refine your query.</div>`;
      return;
    }

    container.innerHTML = top.map((item, idx) => `
      <button type="button" class="search-hit-item" data-search-idx="${idx}">
        <div style="min-width:0;">
          <div style="font-size:13px; font-weight:600; color:var(--text-main); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${this.escapeHtml(item.label)}</div>
          <div style="font-size:11px; color:var(--text-muted);">${this.escapeHtml(item.meta)}</div>
        </div>
        <span class="badge badge-blue" style="flex-shrink:0;">${this.escapeHtml(item.category)}</span>
      </button>
    `).join('');

    container.querySelectorAll('[data-search-idx]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-search-idx'));
        document.getElementById('globalSearchModal')?.classList.add('hidden');
        top[idx]?.action?.();
      });
    });
  },

  buildDiagnosticsPayload() {
    const telemetry = window.AzdoEnterpriseClient?.getTelemetry?.() || {
      totalRequests: 0, cacheHits: 0, cacheMisses: 0, throttled429Count: 0, retryCount: 0, errorCount: 0, avgLatencyMs: 0, cacheSize: 0, inFlight: 0, recentErrors: []
    };
    const session = window.AzdoSecurity?.AuthManager?.getSessionInfo?.() || { authenticated: false, org: '', authType: 'none' };
    const auditLog = window.AzdoSecurity?.AuthManager?.getAuditLog?.() || [];
    const payload = {
      generatedAt: new Date().toISOString(),
      session: {
        authenticated: !!session.authenticated,
        org: session.org || 'Disconnected',
        authType: session.authType || 'none',
        isOrgAdmin: !!this.isOrgAdmin,
        authorizedProjectCount: (this.cachedProjects || []).length
      },
      armConnection: {
        armConnected: !!window.AzdoSecurity?.AzureMonitorAuth?.isArmAuthenticated?.(),
        armAuthExpired: !!window.AppServicesModule?.armAuthExpired,
        armThrottleCount: Number(window.AppServicesModule?.armThrottleCount || 0)
      },
      enterpriseClient: telemetry,
      recentAuditEvents: auditLog.slice(-15)
    };
    return window.AzdoSecurity?.redactSensitiveObject ? window.AzdoSecurity.redactSensitiveObject(payload) : payload;
  },

  renderDiagnosticsSummary() {
    const body = document.getElementById('diagnosticsSummaryBody');
    if (!body) return;
    const diag = this.buildDiagnosticsPayload();
    const ec = diag.enterpriseClient || {};
    const hitRate = (ec.cacheHits + ec.cacheMisses) > 0
      ? `${Math.round((ec.cacheHits / (ec.cacheHits + ec.cacheMisses)) * 100)}%`
      : '0%';
    const armLabel = diag.armConnection.armAuthExpired
      ? 'Expired (401)'
      : (diag.armConnection.armConnected ? 'Connected' : 'Not Connected');
    const auditRows = (diag.recentAuditEvents || []).slice().reverse().slice(0, 6);

    body.innerHTML = `
      <div class="diagnostics-grid">
        <div class="diag-metric-box"><div class="diag-metric-label">API Requests</div><div class="diag-metric-val">${Number(ec.totalRequests || 0).toLocaleString()}</div></div>
        <div class="diag-metric-box"><div class="diag-metric-label">Avg Latency</div><div class="diag-metric-val">${Number(ec.avgLatencyMs || 0)} ms</div></div>
        <div class="diag-metric-box"><div class="diag-metric-label">Cache Hit Rate</div><div class="diag-metric-val">${this.escapeHtml(hitRate)} (${Number(ec.cacheSize || 0)})</div></div>
        <div class="diag-metric-box"><div class="diag-metric-label">HTTP 429 Throttles</div><div class="diag-metric-val">${Number((ec.throttled429Count || 0) + (diag.armConnection.armThrottleCount || 0))}</div></div>
        <div class="diag-metric-box"><div class="diag-metric-label">Auto Retries</div><div class="diag-metric-val">${Number(ec.retryCount || 0)}</div></div>
        <div class="diag-metric-box"><div class="diag-metric-label">ARM Session</div><div class="diag-metric-val" style="font-size:13px;">${this.escapeHtml(armLabel)}</div></div>
      </div>
      <div style="font-size:12px; color:var(--text-muted); margin-bottom:8px;">
        <strong>Org:</strong> ${this.escapeHtml(diag.session.org)} &nbsp;|&nbsp;
        <strong>Auth Mode:</strong> ${this.escapeHtml(diag.session.authType)} &nbsp;|&nbsp;
        <strong>Errors Logged:</strong> ${Number(ec.errorCount || 0)}
      </div>
      <div style="font-size:12px; font-weight:700; margin-bottom:6px;">Recent Audit Events (${auditRows.length})</div>
      <div style="max-height:140px; overflow-y:auto; border:1px solid var(--azure-border); border-radius:6px; padding:8px; background:var(--azure-surface-alt); font-family:Consolas, monospace; font-size:11px;">
        ${auditRows.length ? auditRows.map(ev => `<div>${this.escapeHtml(ev.ts || '')} — ${this.escapeHtml(ev.action || '')} (${this.escapeHtml(ev.org || '-')})</div>`).join('') : '<span style="color:var(--text-muted);">No security audit events recorded yet.</span>'}
      </div>
    `;
  },

  openDiagnosticsModal() {
    this.renderDiagnosticsSummary();
    document.getElementById('diagnosticsModal')?.classList.remove('hidden');
  },

  exportDiagnosticsJson() {
    const payload = this.buildDiagnosticsPayload();
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `azdo-hub-diagnostics-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(a.href); }, 100);
    this.setStatus('Redacted diagnostics report exported.', 'success');
  },

  async generateEntraPkceUrl() {
    const outEl = document.getElementById('entraPkceResult');
    const clientId = (document.getElementById('entraClientId')?.value || '').trim();
    const tenantId = (document.getElementById('entraTenantId')?.value || 'organizations').trim() || 'organizations';
    const redirectUri = `${window.location.origin}${window.location.pathname}`;
    if (!clientId) {
      return this.showModal('Enter your Microsoft Entra ID App Registration Client (Application) ID first.');
    }
    try {
      const req = await window.AzdoSecurity.AuthManager.buildEntraPkceAuthRequest({ tenantId, clientId, redirectUri });
      const tx = { codeVerifier: req.codeVerifier, state: req.state, tenantId, clientId, redirectUri, createdAt: Date.now() };
      this.pendingPkceRequest = tx;
      try {
        // Ephemeral PKCE transaction only (non-secret verifier + CSRF state; expires in 10 min and is scrubbed on return)
        sessionStorage.setItem('azdo_entra_pkce_tx', JSON.stringify(tx));
      } catch (_) { }
      const safeUrl = window.AzdoSecurity.sanitizeUrl(req.authorizeUrl, '');
      if (outEl && safeUrl) {
        outEl.innerHTML = `<div style="margin-bottom:4px; color:var(--azure-green-text); font-weight:600;">PKCE S256 Authorization URL Ready (state: ${this.escapeHtml(req.state)}):</div><a href="${this.escapeHtml(safeUrl)}" rel="noopener noreferrer" style="color:var(--azure-blue); font-weight:600;">Launch Microsoft Entra ID Sign-In →</a>`;
        outEl.classList.remove('hidden');
      }
    } catch (e) {
      this.showModal(`PKCE Error: ${e.message}`);
    }
  },

  async handleEntraPkceCallback(searchStr = null) {
    const rawSearch = searchStr !== null ? String(searchStr) : (window.location.search || '');
    if (!rawSearch) return false;
    const qs = new URLSearchParams(rawSearch);
    const code = qs.get('code');
    const state = qs.get('state');
    if (!code || !state) return false;

    // Immediately scrub OAuth authorization code & state from URL bar / browser history
    try {
      const cleanUrl = `${window.location.pathname}${window.location.hash || ''}`;
      window.history?.replaceState?.({}, document.title, cleanUrl);
    } catch (_) { }

    let tx = (this.pendingPkceRequest && this.pendingPkceRequest.state === state) ? this.pendingPkceRequest : null;
    if (!tx) {
      try {
        const rawTx = sessionStorage.getItem('azdo_entra_pkce_tx');
        if (rawTx) tx = JSON.parse(rawTx);
      } catch (_) { }
    }
    try { sessionStorage.removeItem('azdo_entra_pkce_tx'); } catch (_) { }
    this.pendingPkceRequest = null;

    if (!tx || tx.state !== state || (Date.now() - Number(tx.createdAt || 0)) > 10 * 60 * 1000) {
      this.showModal('Entra ID PKCE login state was invalid or expired. Please restart sign-in.');
      return false;
    }

    try {
      const tokenUrl = `https://login.microsoftonline.com/${encodeURIComponent(tx.tenantId || 'organizations')}/oauth2/v2.0/token`;
      const formBody = new URLSearchParams({
        client_id: tx.clientId,
        grant_type: 'authorization_code',
        code,
        redirect_uri: tx.redirectUri || `${window.location.origin}${window.location.pathname}`,
        code_verifier: tx.codeVerifier
      });
      const res = await fetch(tokenUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: formBody.toString()
      });
      if (!res.ok) {
        this.goToScreen(2);
        this.showModal(`Entra ID token exchange returned HTTP ${res.status}. Ensure your Entra App Registration platform is configured as Single-Page Application (SPA) with this Redirect URI, or paste the Bearer token directly.`);
        return false;
      }
      const tokenJson = await res.json();
      const accessToken = String(tokenJson?.access_token || '').trim();
      if (!accessToken) {
        this.showModal('Entra ID token exchange response did not contain an access_token.');
        return false;
      }

      this.goToScreen(2);
      const authSelect = document.getElementById('authModeSelect');
      if (authSelect) authSelect.value = 'bearer';
      const patInput = document.getElementById('targetPat');
      if (patInput) patInput.value = accessToken;

      const orgSlug = document.getElementById('targetOrg')?.value?.trim();
      if (orgSlug) {
        await this.connectAndGoToStep3();
      } else {
        this.setStatus('Entra ID Bearer token acquired cleanly in memory. Enter your Organization Name and click Connect Workspace.', 'success');
      }
      return true;
    } catch (err) {
      this.goToScreen(2);
      this.showModal(`Entra ID PKCE callback error: ${err?.message || 'Network/CORS blocked'}`);
      return false;
    }
  },

  switchOrg() {
    window.AzdoEnterpriseClient?.invalidateCache();
    this.isOrgAdmin = false;
    this.currentUser = null;
    this.cachedProjects = [];
    this.cachedRepos = [];

    // Reset UI state and dashboard
    if (window.DashboardModule?.reset) {
      window.DashboardModule.reset();
    }
    if (window.ExecutiveModule?.reset) {
      window.ExecutiveModule.reset();
    }

    // Reset project selector
    const select = document.getElementById('projectSelect');
    if (select) {
      select.innerHTML = '<option value="">-- Choose Project --</option>';
      select.disabled = false;
    }

    // Reset connection header text
    const connText = document.getElementById('suiteConnectionText');
    if (connText) {
      connText.textContent = 'Not Connected';
    }
    const orgCrumb = document.getElementById('suiteBreadcrumbOrg');
    if (orgCrumb) {
      orgCrumb.textContent = 'dev.azure.com';
    }
    const projCrumb = document.getElementById('suiteBreadcrumbProject');
    if (projCrumb) {
      projCrumb.textContent = 'Overview';
    }
    const activeLabel = document.getElementById('activeProjectLabel');
    if (activeLabel) {
      activeLabel.textContent = 'Select Project';
    }
    const teamNameEl = document.getElementById('azDashTeamName');
    if (teamNameEl) {
      teamNameEl.textContent = 'Select a Project';
    }
    const orgCode = document.getElementById('portalOrgCode');
    if (orgCode) {
      orgCode.textContent = 'dev.azure.com';
    }
    const activePath = document.getElementById('portalActivePath');
    if (activePath) {
      activePath.textContent = '/dev.azure.com/overview';
    }

    // Hide status bar
    const statusBar = document.getElementById('statusBar');
    if (statusBar) {
      statusBar.classList.add('hidden');
    }

    // Reset data and tables
    this.resetDataAndTables();

    // Clear all credentials and form inputs on Connect to Azure DevOps Service page (Screen 2)
    if (window.AzdoSecurity?.AuthManager) {
      window.AzdoSecurity.AuthManager.clearSession('switch_org');
    }
    this.clearAuthInputs();

    // Redirect to Screen 2 (Connect to Azure DevOps Service)
    this.goToScreen(2);

    // Focus the organization input
    setTimeout(() => {
      document.getElementById('targetOrg')?.focus();
    }, 50);
  },

  clearAuthInputs() {
    const orgInput = document.getElementById('targetOrg');
    if (orgInput) orgInput.value = '';

    const patInput = document.getElementById('targetPat');
    if (patInput) patInput.value = '';

    const chk = document.getElementById('chkRememberCreds');
    if (chk) chk.checked = false;

    const btn = document.getElementById('btnConnect');
    if (btn) {
      btn.innerHTML = `Connect Workspace <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="5" y1="12" x2="19" y2="12"></line><polyline points="12 5 19 12 12 19"></polyline></svg>`;
      btn.disabled = false;
    }

    // Clear remembered credentials from storage (never store PATs)
    localStorage.removeItem('ado_saved');
    localStorage.removeItem('ado_org');
    localStorage.removeItem('ado_pat');
    if (window.AzdoSecurity?.AuthManager) {
      window.AzdoSecurity.AuthManager.scrubLegacyPersistentSecrets();
    }

    this.updateOrgPath();
  },

  resetDataAndTables() {
    this.resetTablePlaceholders();

    if (window.RepoModule) {
      window.RepoModule.branches = [];
      window.RepoModule.filteredBranches = [];
      window.RepoModule.prs = [];
      window.RepoModule.filteredPrs = [];
      window.RepoModule.policies = [];
      window.RepoModule.filteredPolicies = [];
      window.RepoModule.currentRepoLabel = '';
      window.RepoModule.currentPat = '';
      window.RepoModule.staleBranchesCount = 0;
      window.RepoModule.activePrsCount = 0;
      window.RepoModule.completedPrsCount = 0;
    }

    if (window.AccessModule) {
      window.AccessModule.items = [];
      window.AccessModule.index = 0;
      window.AccessModule.currentProject = '';
      window.AccessModule.currentOrg = '';
    }

    if (window.ActivityModule) {
      window.ActivityModule.commits = [];
      window.ActivityModule.allCommits = [];
      window.ActivityModule.commitIndex = 0;
      window.ActivityModule.prs = [];
      window.ActivityModule.prIndex = 0;
      window.ActivityModule.currentProject = '';
      window.ActivityModule.currentOrg = '';
    }

    const pipeMod = window.PipelineModule || window.PipelinesModule;
    if (pipeMod) {
      pipeMod.runs = [];
      pipeMod.index = 0;
      pipeMod.currentProject = '';
      pipeMod.currentOrg = '';
    }

    const wiMod = window.WorkItemModule || window.WorkItemsModule;
    if (wiMod) {
      wiMod.items = [];
      wiMod.index = 0;
      wiMod.currentProject = '';
      wiMod.currentOrg = '';
      wiMod.currentPat = '';
    }

    const poolMod = window.AgentPoolModule || window.AgentPoolsModule;
    if (poolMod) {
      poolMod.pools = [];
      poolMod.allAgents = [];
      poolMod.index = 0;
      poolMod.currentProject = '';
      poolMod.currentOrg = '';
    }

    if (window.ServiceConnectionModule) {
      window.ServiceConnectionModule.items = [];
      window.ServiceConnectionModule.endpoints = [];
      window.ServiceConnectionModule.allEndpoints = [];
      window.ServiceConnectionModule.index = 0;
      window.ServiceConnectionModule.currentProject = '';
      window.ServiceConnectionModule.currentOrg = '';
    }

    if (window.DashboardModule?.reset) {
      window.DashboardModule.reset();
    }
    if (window.ExecutiveModule?.reset) {
      window.ExecutiveModule.reset();
    }

    if (typeof this.populateDashboardProjectMenu === 'function') {
      this.populateDashboardProjectMenu();
    }
  },

  getOrg() {
    const activeOrg = window.AzdoSecurity?.AuthManager?.getOrg();
    if (activeOrg) return activeOrg;
    const raw = document.getElementById('targetOrg')?.value || '';
    return window.AzdoSecurity
      ? window.AzdoSecurity.sanitizeOrgSlug(raw)
      : raw.trim().replace(/^https?:\/\//, '').replace(/^dev\.azure\.com\//, '').split('/')[0] || '';
  },

  getPat() {
    // Return empty once authenticated so plaintext PATs are never cached on modules or DOM
    if (window.AzdoSecurity?.AuthManager?.isAuthenticated()) {
      return '';
    }
    return document.getElementById('targetPat')?.value.trim() || '';
  },

  getAuthHeader() {
    if (window.AzdoSecurity) {
      const h = window.AzdoSecurity.getAuthHeader();
      if (h) return h;
    }
    const pat = this.getPat();
    return pat ? ('Basic ' + btoa(':' + pat)) : '';
  },

  updateOrgPath() {
    const raw = document.getElementById('targetOrg')?.value || '';
    const org = window.AzdoSecurity ? window.AzdoSecurity.sanitizeOrgSlug(raw) : this.getOrg();
    const link = document.getElementById('generatedUrlLink');
    if (link) {
      link.href = org ? `https://dev.azure.com/${encodeURIComponent(org)}` : '#';
      link.textContent = org ? `https://dev.azure.com/${org}` : 'https://dev.azure.com/';
    }
  },

  async fetchAdoAbsolute(url, auth, opts = {}) {
    const header = auth || this.getAuthHeader();
    if (!header) {
      throw new Error('Authentication session is missing or expired.');
    }
    if (window.AzdoEnterpriseClient) {
      return window.AzdoEnterpriseClient.fetchJson(url, {
        method: opts.method || 'GET',
        org: opts.org || this.getOrg(),
        project: opts.project || (document.getElementById('projectSelect')?.value || '*'),
        userId: this.currentUser?.id || 'active',
        headers: { 'Authorization': header, ...(opts.headers || {}) },
        body: opts.body,
        bypassCache: !!opts.bypassCache,
        useCache: opts.useCache !== false,
        maxRetries: opts.maxRetries
      });
    }
    const controller = window.AzdoSecurity?.AuthManager?.registerAbortController();
    try {
      const res = await fetch(url, {
        headers: { 'Authorization': header, 'Accept': 'application/json' },
        signal: controller ? controller.signal : undefined
      });
      if (res.status === 203 || res.status === 401) {
        throw new Error('HTTP 401/203: Authentication failed or session expired.');
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
      const ct = (res.headers?.get('content-type') || '').toLowerCase();
      if (ct && !ct.includes('application/json') && !ct.includes('text/plain')) {
        throw new Error('Unexpected non-JSON response from Azure DevOps (check authentication).');
      }
      return await res.json();
    } finally {
      window.AzdoSecurity?.AuthManager?.releaseAbortController(controller);
    }
  },

  async fetchAdoAllPages(org, path, auth, opts = {}) {
    const cleanOrg = window.AzdoSecurity ? window.AzdoSecurity.sanitizeOrgSlug(org) : org;
    if (!cleanOrg) throw new Error('Invalid Azure DevOps organization name.');
    const cleanPath = String(path || '').replace(/^\/+/, '');
    const fullUrl = `https://dev.azure.com/${encodeURIComponent(cleanOrg)}/${cleanPath}`;
    if (window.AzdoEnterpriseClient) {
      return window.AzdoEnterpriseClient.fetchAllPages(fullUrl, {
        org: cleanOrg,
        project: opts.project || (document.getElementById('projectSelect')?.value || '*'),
        userId: this.currentUser?.id || 'active',
        headers: { 'Authorization': auth || this.getAuthHeader() },
        bypassCache: !!opts.bypassCache,
        maxPages: opts.maxPages
      });
    }
    return this.fetchAdoAbsolute(fullUrl, auth, opts);
  },

  recordOrgInHistory(org) {
    const cleanOrg = window.AzdoSecurity ? window.AzdoSecurity.sanitizeOrgSlug(org) : org;
    if (!cleanOrg) return [];
    const existing = this.getKnownOrganizations().filter(o => o !== cleanOrg);
    const updated = [cleanOrg, ...existing].slice(0, 10);
    try {
      localStorage.setItem('ado_org_history', JSON.stringify(updated));
    } catch (_) { }
    return updated;
  },

  getKnownOrganizations() {
    try {
      const raw = JSON.parse(localStorage.getItem('ado_org_history') || '[]');
      if (!Array.isArray(raw)) return [];
      return raw.map(o => window.AzdoSecurity ? window.AzdoSecurity.sanitizeOrgSlug(o) : o).filter(Boolean);
    } catch (_) {
      return [];
    }
  },

  async fetchAdo(org, path, auth, opts = {}) {
    const cleanOrg = window.AzdoSecurity ? window.AzdoSecurity.sanitizeOrgSlug(org) : org;
    if (!cleanOrg) throw new Error('Invalid Azure DevOps organization name.');
    const cleanPath = String(path || '').replace(/^\/+/, '');
    return this.fetchAdoAbsolute(`https://dev.azure.com/${encodeURIComponent(cleanOrg)}/${cleanPath}`, auth, opts);
  },

  showModal(msg) {
    document.getElementById('modalMessage').textContent = msg;
    document.getElementById('validationModal')?.classList.remove('hidden');
  },

  closeModal() {
    document.getElementById('validationModal')?.classList.add('hidden');
  },

  setStatus(msg, type = 'info', retryAction = null) {
    const bar = document.getElementById('statusBar');
    if (!bar) return;
    const textEl = document.getElementById('statusBarText');
    const retryBtn = document.getElementById('btnStatusRetry');
    if (textEl) {
      textEl.textContent = msg;
    } else {
      bar.textContent = msg;
    }
    if (type === 'error' && typeof retryAction === 'function') {
      this.lastRetryAction = retryAction;
      retryBtn?.classList.remove('hidden');
    } else {
      if (type !== 'error') this.lastRetryAction = null;
      retryBtn?.classList.add('hidden');
    }
    bar.className = `status-banner status-${type}`;
    bar.classList.remove('hidden');
  },

  retryLastFailedAction() {
    if (typeof this.lastRetryAction === 'function') {
      const fn = this.lastRetryAction;
      this.lastRetryAction = null;
      fn();
    } else {
      this.triggerActiveInspect();
    }
  },

  getDashboardWidgetPrefKey() {
    return 'hub_dash_widgets_v1';
  },

  getDefaultDashboardWidgetPrefs() {
    return {
      widgetPipelineHealth: true,
      widgetWorkItemDist: true,
      widgetSprintBurndown: true,
      widgetCumulativeFlow: true,
      widgetOpenPrTable: true,
      widgetRecentActivity: true
    };
  },

  loadDashboardWidgetPrefs() {
    try {
      const raw = localStorage.getItem(this.getDashboardWidgetPrefKey());
      if (!raw) return this.getDefaultDashboardWidgetPrefs();
      return { ...this.getDefaultDashboardWidgetPrefs(), ...JSON.parse(raw) };
    } catch (_) {
      return this.getDefaultDashboardWidgetPrefs();
    }
  },

  applyDashboardWidgetPrefs() {
    const prefs = this.loadDashboardWidgetPrefs();
    Object.keys(prefs).forEach(widgetId => {
      const el = document.getElementById(widgetId);
      if (el) el.classList.toggle('hidden', prefs[widgetId] === false);
    });
    return prefs;
  },

  openDashEditModal() {
    const prefs = this.loadDashboardWidgetPrefs();
    document.querySelectorAll('.dash-widget-toggle').forEach(cb => {
      cb.checked = prefs[cb.value] !== false;
    });
    document.getElementById('dashEditModal')?.classList.remove('hidden');
  },

  saveDashboardWidgetPrefsFromModal() {
    const prefs = this.getDefaultDashboardWidgetPrefs();
    document.querySelectorAll('.dash-widget-toggle').forEach(cb => {
      prefs[cb.value] = !!cb.checked;
    });
    try {
      localStorage.setItem(this.getDashboardWidgetPrefKey(), JSON.stringify(prefs));
    } catch (_) { }
    this.applyDashboardWidgetPrefs();
    document.getElementById('dashEditModal')?.classList.add('hidden');
    this.setStatus('Dashboard widget preferences applied.', 'success');
  },

  resetDashboardWidgetPrefs() {
    const defaults = this.getDefaultDashboardWidgetPrefs();
    try {
      localStorage.setItem(this.getDashboardWidgetPrefKey(), JSON.stringify(defaults));
    } catch (_) { }
    document.querySelectorAll('.dash-widget-toggle').forEach(cb => {
      cb.checked = true;
    });
    this.applyDashboardWidgetPrefs();
    this.setStatus('Dashboard widgets reset to default layout.', 'success');
  },

  initServiceHitTracking() {
    const tracker = window.AzdoSecurity?.ServiceHitTracker;
    if (!tracker) return;
    tracker.installFetchObserver();
    tracker.recordAppVisit();
  },

  openDashSettingsModal() {
    const org = this.getOrg() || 'Not Connected';
    const project = document.getElementById('projectSelect')?.value || 'None';
    const authMode = window.AzdoSecurity?.AuthManager?.getAuthType?.() || 'pat';
    const lastUpdated = document.getElementById('dashLastUpdatedText')?.textContent?.trim() || 'Never';
    const auditCount = window.AzdoSecurity?.AuthManager?.getAuditLog?.().length || 0;
    const hitStats = window.AzdoSecurity?.ServiceHitTracker?.getStats?.();
    const hitsText = hitStats
      ? `App Opens: ${hitStats.appVisits} | Total API Hits: ${hitStats.totalApiHits}`
      : '';
    const tel = window.AzdoEnterpriseClient?.getTelemetry?.();
    const telText = tel
      ? `Requests: ${tel.totalRequests} | Cache Hits: ${tel.cacheHits} | 429 Throttles: ${tel.throttled429Count} | Retries: ${tel.retryCount} | Avg Latency: ${tel.avgLatencyMs}ms`
      : 'Telemetry Ready';
    this.showModal(
      `Session Diagnostics — Organization: ${org} | Known Orgs: ${this.getKnownOrganizations().length} | Active Project: ${project} | Auth Mode: ${String(authMode).toUpperCase()} | Freshness: ${lastUpdated} | Audit Events: ${auditCount} | ${hitsText ? hitsText + ' | ' : ''}${telText}`
    );
  },

  submitFeedbackReport() {
    const textarea = document.getElementById('feedbackComment');
    const statusMsg = document.getElementById('feedbackStatusMsg');
    const rawComment = (textarea?.value || '').trim();
    const showFeedbackError = (msg) => {
      if (statusMsg) {
        statusMsg.textContent = msg;
        statusMsg.style.color = 'var(--status-failed, #d13438)';
        statusMsg.classList.remove('hidden');
      } else {
        this.setStatus(msg, 'error');
      }
    };

    if (!rawComment || rawComment.length < 10) {
      showFeedbackError('Please enter at least 10 characters describing your feedback or issue.');
      return { submitted: false, reason: 'validation_failed' };
    }

    const sanitizedComment = window.AzdoSecurity ? window.AzdoSecurity.redactText(rawComment) : rawComment;
    const payload = {
      exportedAt: new Date().toISOString(),
      view: this.currentView || 'dashboard',
      theme: this.currentTheme || 'light',
      organization: this.getOrg() || '',
      project: document.getElementById('projectSelect')?.value || '',
      comment: sanitizedComment
    };

    try {
      const jsonStr = JSON.stringify(payload, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `azdo-hub-feedback-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      showFeedbackError(`Unable to generate feedback report: ${err.message}`);
      return { submitted: false, reason: 'export_failed' };
    }

    if (textarea) textarea.value = '';
    if (statusMsg) statusMsg.classList.add('hidden');
    document.getElementById('feedbackModal')?.classList.add('hidden');
    this.setStatus('Sanitized feedback diagnostic report downloaded (no server upload performed).', 'success');
    return { submitted: true, payload };
  },

  enableTableSorting() {
    const root = document.getElementById('mainDashboard');
    if (!root || root.dataset.sortBound === 'true') return;
    root.dataset.sortBound = 'true';
    root.addEventListener('click', (e) => {
      const th = e.target.closest('table.portal-table thead th');
      if (!th) return;
      const table = th.closest('table');
      const tbody = table?.querySelector('tbody');
      if (!table || !tbody) return;
      const headers = Array.from(th.parentElement.children);
      const colIdx = headers.indexOf(th);
      if (colIdx < 0) return;

      const currentDir = th.getAttribute('aria-sort') === 'ascending' ? 'descending' : 'ascending';
      headers.forEach(h => {
        h.removeAttribute('aria-sort');
        h.classList.add('sortable-th');
      });
      th.setAttribute('aria-sort', currentDir);

      const rows = Array.from(tbody.querySelectorAll('tr')).filter(r => r.children.length > colIdx);
      const dirMult = currentDir === 'ascending' ? 1 : -1;
      rows.sort((a, b) => {
        const va = (a.children[colIdx]?.textContent || '').trim();
        const vb = (b.children[colIdx]?.textContent || '').trim();
        const na = Number(va.replace(/[,%ms]/g, ''));
        const nb = Number(vb.replace(/[,%ms]/g, ''));
        if (va !== '' && vb !== '' && !Number.isNaN(na) && !Number.isNaN(nb)) {
          return (na - nb) * dirMult;
        }
        return va.localeCompare(vb, undefined, { numeric: true, sensitivity: 'base' }) * dirMult;
      });
      rows.forEach(r => tbody.appendChild(r));
    });
  },

  setKpis(scope, l2, v2, l3, v3, l4, v4) {
    const k1 = document.getElementById('kpi-1-val');
    const k2l = document.getElementById('kpi-2-label');
    const k2v = document.getElementById('kpi-2-val');
    const k3l = document.getElementById('kpi-3-label');
    const k3v = document.getElementById('kpi-3-val');
    const k4l = document.getElementById('kpi-4-label');
    const k4v = document.getElementById('kpi-4-val');

    if (k1) k1.textContent = scope;
    if (k2l) k2l.textContent = l2;
    if (k2v) k2v.textContent = v2;
    if (k3l) k3l.textContent = l3;
    if (k3v) k3v.textContent = v3;
    if (k4l) k4l.textContent = l4;
    if (k4v) k4v.textContent = v4;
  },

  setRepoKpis(repoName, totalBranches, staleBranches, totalPrs, activePrs, completedPrs) {
    const k1l = document.getElementById('kpi-1-label');
    const k1v = document.getElementById('kpi-1-val');
    const k2l = document.getElementById('kpi-2-label');
    const k2v = document.getElementById('kpi-2-val');
    const k3l = document.getElementById('kpi-3-label');
    const k3v = document.getElementById('kpi-3-val');
    const k4l = document.getElementById('kpi-4-label');
    const k4v = document.getElementById('kpi-4-val');
    const k5l = document.getElementById('kpi-5-label');
    const k5v = document.getElementById('kpi-5-val');

    if (k1l) k1l.textContent = 'REPOSITORY';
    if (k1v) k1v.textContent = repoName || '-';

    if (k2l) k2l.textContent = 'BRANCHES';
    if (k2v) k2v.textContent = `${totalBranches} (${staleBranches} Stale)`;

    if (k3l) k3l.textContent = 'TOTAL PRS';
    if (k3v) k3v.textContent = totalPrs !== undefined ? totalPrs : 0;

    if (k4l) k4l.textContent = 'ACTIVE PRS';
    if (k4v) k4v.textContent = activePrs !== undefined ? activePrs : 0;

    if (k5l) k5l.textContent = 'COMPLETED PRS';
    if (k5v) k5v.textContent = completedPrs !== undefined ? completedPrs : 0;
  },

  async getAuthenticatedUser(org, auth) {
    this.lastAuthError = '';
    try {
      const cleanOrg = window.AzdoSecurity ? window.AzdoSecurity.sanitizeOrgSlug(org) : org;
      const data = await this.fetchAdo(cleanOrg, '_apis/connectionData?api-version=7.1-preview.1', auth, { bypassCache: true });
      const user = data.authenticatedUser || data.authorizedUser || {};
      const userId = user.id || '';
      let descriptor = user.descriptor || user.subjectDescriptor || '';
      if (!userId || userId === 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' || descriptor.startsWith('System:PublicAccess')) {
        this.lastAuthError = 'Azure DevOps returned Anonymous/PublicAccess identity — credential was not accepted.';
        return null;
      }

      // If descriptor is an identity descriptor (like Microsoft.IdentityModel.Claims...), attempt to resolve Graph descriptor
      let graphDescriptor = '';
      if (descriptor.startsWith('aad.') || descriptor.startsWith('msa.')) {
        graphDescriptor = descriptor;
      } else if (userId) {
        try {
          const descData = await this.fetchAdoAbsolute(
            `https://vssps.dev.azure.com/${encodeURIComponent(cleanOrg)}/_apis/graph/descriptors/${encodeURIComponent(userId)}?api-version=7.1-preview.1`,
            auth
          );
          graphDescriptor = descData.value || '';
        } catch (_) { }
      }

      return {
        id: userId,
        displayName: user.providerDisplayName || user.customDisplayName || '',
        email: (user.mailAddress || user.uniqueName || '').toLowerCase(),
        descriptor: descriptor,
        graphDescriptor: graphDescriptor,
        isOrgAdmin: false
      };
    } catch (e) {
      this.lastAuthError = e?.message || String(e || '');
      console.warn('Could not query _apis/connectionData:', e);
      return null;
    }
  },

  isUserAuthorizedForProject(projectName) {
    if (!projectName) return false;
    // Organization administrators have complete access to all projects in the organization
    if (this.isOrgAdmin) return true;
    const clean = projectName.trim().toLowerCase();
    return (this.cachedProjects || []).some(p => p.name.trim().toLowerCase() === clean);
  },

  async isOrganizationAdministrator(org, auth, user) {
    if (!user) return false;
    const cleanOrg = window.AzdoSecurity ? window.AzdoSecurity.sanitizeOrgSlug(org) : org;
    if (!cleanOrg) return false;

    // Strategy 1: Check via Identities API with queryMembership=Expanded (match immutable user.id only)
    try {
      const endpoints = [
        `https://vssps.dev.azure.com/${encodeURIComponent(cleanOrg)}/_apis/identities?searchFilter=General&filterValue=Project%20Collection%20Administrators&queryMembership=Expanded&api-version=7.1-preview.1`,
        `https://dev.azure.com/${encodeURIComponent(cleanOrg)}/_apis/identities?searchFilter=General&filterValue=Project%20Collection%20Administrators&queryMembership=Expanded&api-version=7.1-preview.1`
      ];

      for (const idUrl of endpoints) {
        try {
          const idData = await this.fetchAdoAbsolute(idUrl, auth);
          const pcaIdentities = (idData.value || []).filter(item => {
            const dName = (item.providerDisplayName || item.customDisplayName || item.displayName || '').trim().toLowerCase();
            const aName = (item.properties?.AccountName?.$value || '').trim().toLowerCase();
            return dName === 'project collection administrators' ||
              dName === 'organization administrators' ||
              aName.endsWith('\\project collection administrators') ||
              aName === 'project collection administrators';
          });

          for (const pca of pcaIdentities) {
            const members = pca.members || pca.memberIds || [];
            if (user.id && members.some(m => String(m).toLowerCase() === String(user.id).toLowerCase())) {
              return true;
            }
          }
        } catch (_) { }
      }
    } catch (e) {
      console.warn('[Auth] Identities check notice:', e);
    }

    // Strategy 2: Check via Graph API (Project Collection Administrators Group Memberships)
    try {
      const groupsUrl = `https://vssps.dev.azure.com/${encodeURIComponent(cleanOrg)}/_apis/graph/groups?api-version=7.1-preview.1`;
      const gData = await this.fetchAdoAbsolute(groupsUrl, auth);
      const pcaGroup = (gData.value || []).find(g => {
        const dName = (g.displayName || '').trim().toLowerCase();
        const pName = (g.principalName || '').trim().toLowerCase();
        return dName === 'project collection administrators' ||
          dName === 'organization administrators' ||
          pName.endsWith('\\project collection administrators') ||
          pName.endsWith('\\organization administrators');
      });

      if (pcaGroup && pcaGroup.descriptor) {
        let userGraphDescriptor = user.graphDescriptor || user.descriptor || '';
        if (!userGraphDescriptor.startsWith('aad.') && !userGraphDescriptor.startsWith('msa.') && user.id) {
          try {
            const descData = await this.fetchAdoAbsolute(
              `https://vssps.dev.azure.com/${encodeURIComponent(cleanOrg)}/_apis/graph/descriptors/${encodeURIComponent(user.id)}?api-version=7.1-preview.1`,
              auth
            );
            userGraphDescriptor = descData.value || '';
          } catch (_) { }
        }

        if (userGraphDescriptor) {
          try {
            const upData = await this.fetchAdoAbsolute(
              `https://vssps.dev.azure.com/${encodeURIComponent(cleanOrg)}/_apis/graph/memberships/${encodeURIComponent(userGraphDescriptor)}?direction=up&api-version=7.1-preview.1`,
              auth
            );
            const parentDescriptors = (upData.value || []).map(m => m.containerDescriptor);
            if (parentDescriptors.includes(pcaGroup.descriptor)) {
              return true;
            }
          } catch (_) { }
        }

        // 2b. Downward membership check by descriptor or verified email/UPN only (never displayName)
        try {
          const downData = await this.fetchAdoAbsolute(
            `https://vssps.dev.azure.com/${encodeURIComponent(cleanOrg)}/_apis/graph/memberships/${encodeURIComponent(pcaGroup.descriptor)}?direction=down&api-version=7.1-preview.1`,
            auth
          );
          const memberDescriptors = new Set((downData.value || []).map(m => m.memberDescriptor));

          if (userGraphDescriptor && memberDescriptors.has(userGraphDescriptor)) {
            return true;
          }

          for (const mDesc of Array.from(memberDescriptors).slice(0, 40)) {
            try {
              const uData = await this.fetchAdoAbsolute(
                `https://vssps.dev.azure.com/${encodeURIComponent(cleanOrg)}/_apis/graph/users/${encodeURIComponent(mDesc)}?api-version=7.1-preview.1`,
                auth
              );
              const uMail = (uData.mailAddress || uData.principalName || '').toLowerCase();
              if (user.email && uMail && uMail === user.email) {
                return true;
              }
            } catch (_) { }
          }
        } catch (_) { }
      }
    } catch (e) {
      console.warn('[Auth] Graph API admin check notice:', e);
    }

    // Strategy 3: Check via User Entitlements API
    if (user && user.id) {
      try {
        const entUrl = `https://vsaex.dev.azure.com/${encodeURIComponent(cleanOrg)}/_apis/userentitlements/${encodeURIComponent(user.id)}?api-version=7.1-preview.4`;
        const entData = await this.fetchAdoAbsolute(entUrl, auth);
        const isPcaAssignment = (entData.groupAssignments || []).some(ga => {
          const gName = (ga.group?.displayName || ga.group?.principalName || '').trim().toLowerCase();
          return gName === 'project collection administrators' ||
            gName === 'organization administrators' ||
            gName.endsWith('\\project collection administrators');
        });
        if (isPcaAssignment) {
          return true;
        }
      } catch (e) {
        console.warn('[Auth] User Entitlements admin check notice:', e);
      }
    }

    // Strategy 4: Check via Security Permissions (Collection root permission)
    try {
      const secUrl = `https://dev.azure.com/${encodeURIComponent(cleanOrg)}/_apis/permissions/3e65f728-f8bc-4ecd-adc8-7f5816b6c227/1?tokens=$&alwaysAllowAdministrators=true&api-version=7.1-preview.1`;
      const secData = await this.fetchAdoAbsolute(secUrl, auth);
      if (secData.value === true || (Array.isArray(secData.value) && secData.value[0] === true)) {
        return true;
      }
    } catch (_) { }

    return false;
  },

  async resolveAuthorizedProjects(org, auth, allProjects, user) {
    const authorizedNames = new Set();
    const cleanOrg = window.AzdoSecurity ? window.AzdoSecurity.sanitizeOrgSlug(org) : org;
    if (!cleanOrg) return [];

    // Strategy 1: Fast Graph API Check - Upward memberships across all projects
    let userGraphDescriptor = user?.graphDescriptor || user?.descriptor || '';
    if (user && user.id && (!userGraphDescriptor.startsWith('aad.') && !userGraphDescriptor.startsWith('msa.'))) {
      try {
        const descData = await this.fetchAdoAbsolute(
          `https://vssps.dev.azure.com/${encodeURIComponent(cleanOrg)}/_apis/graph/descriptors/${encodeURIComponent(user.id)}?api-version=7.1-preview.1`,
          auth
        );
        userGraphDescriptor = descData.value || '';
      } catch (_) { }
    }

    if (userGraphDescriptor) {
      try {
        const upData = await this.fetchAdoAbsolute(
          `https://vssps.dev.azure.com/${encodeURIComponent(cleanOrg)}/_apis/graph/memberships/${encodeURIComponent(userGraphDescriptor)}?direction=up&api-version=7.1-preview.1`,
          auth
        );
        const containerDescriptors = (upData.value || []).map(m => m.containerDescriptor);

        if (containerDescriptors.length > 0) {
          await Promise.all(containerDescriptors.slice(0, 30).map(async (cDesc) => {
            try {
              const gInfo = await this.fetchAdoAbsolute(
                `https://vssps.dev.azure.com/${encodeURIComponent(cleanOrg)}/_apis/graph/groups/${encodeURIComponent(cDesc)}?api-version=7.1-preview.1`,
                auth
              );
              const pName = gInfo.principalName || '';
              const match = pName.match(/^\[(.*?)\]\\/);
              if (match && match[1]) {
                authorizedNames.add(match[1].trim().toLowerCase());
              }
            } catch (_) { }
          }));
        }
      } catch (err) {
        console.warn('[Auth] Graph membership upward scan notice:', err);
      }
    }

    // Strategy 2: Organization-level user teams query ($mine=true)
    try {
      const teamsData = await this.fetchAdo(cleanOrg, '_apis/teams?$mine=true&$top=500&api-version=7.1-preview.3', auth);
      const teams = teamsData.value || [];
      teams.forEach(t => {
        if (t.projectName) authorizedNames.add(t.projectName.trim().toLowerCase());
        if (t.projectId) {
          const match = allProjects.find(p => p.id === t.projectId || p.name === t.projectId);
          if (match) authorizedNames.add(match.name.trim().toLowerCase());
        }
      });
    } catch (err) {
      console.warn('[Auth] Organization-level $mine teams query notice:', err);
    }

    // Strategy 3: User Entitlements API (projectEntitlements)
    if (user && user.id) {
      try {
        const entUrl = `https://vsaex.dev.azure.com/${encodeURIComponent(cleanOrg)}/_apis/userentitlements/${encodeURIComponent(user.id)}?api-version=7.1-preview.4`;
        const entData = await this.fetchAdoAbsolute(entUrl, auth);
        (entData.projectEntitlements || []).forEach(pe => {
          if (pe.projectRef?.name) authorizedNames.add(pe.projectRef.name.trim().toLowerCase());
        });
      } catch (entErr) {
        console.warn('[Auth] User entitlements query notice:', entErr);
      }
    }

    // Strategy 4: Project-scoped teams query ($mine=true) and immutable ID/email member match (never displayName)
    const uncheckedProjects = allProjects.filter(p => !authorizedNames.has(p.name.trim().toLowerCase()));
    if (uncheckedProjects.length > 0) {
      await Promise.all(uncheckedProjects.map(async (p) => {
        try {
          const projTeams = await this.fetchAdo(cleanOrg, `_apis/projects/${encodeURIComponent(p.name)}/teams?$mine=true&api-version=6.0`, auth);
          if (projTeams && projTeams.value && projTeams.value.length > 0) {
            authorizedNames.add(p.name.trim().toLowerCase());
            return;
          }

          if (user && (user.email || user.id)) {
            const allTeams = await this.fetchAdo(cleanOrg, `_apis/projects/${encodeURIComponent(p.name)}/teams?$mine=false&$top=10&api-version=6.0`, auth);
            for (const team of (allTeams.value || [])) {
              try {
                const memData = await this.fetchAdo(cleanOrg, `_apis/projects/${encodeURIComponent(p.name)}/teams/${encodeURIComponent(team.id || team.name)}/members?api-version=6.0`, auth);
                const isMember = (memData.value || []).some(m => {
                  const id = m.identity || m;
                  const mEmail = (id.uniqueName || id.mailAddress || '').toLowerCase();
                  return (user.email && mEmail && mEmail === user.email) ||
                    (user.id && (id.id === user.id || m.id === user.id));
                });
                if (isMember) {
                  authorizedNames.add(p.name.trim().toLowerCase());
                  break;
                }
              } catch (_) { }
            }
          }
        } catch (projErr) {
          console.warn(`[Auth] Project "${p.name}" membership check notice:`, projErr.message);
        }
      }));
    }

    // Filter allProjects strictly to ONLY those projects where the user is an authorized member
    return allProjects.filter(p => authorizedNames.has(p.name.trim().toLowerCase()));
  },

  async connectAndGoToStep3(opts = {}) {
    const rawOrgInput = document.getElementById('targetOrg')?.value || '';
    const org = opts.useActiveSession
      ? (window.AzdoSecurity?.AuthManager?.getOrg() || this.getOrg())
      : (window.AzdoSecurity ? window.AzdoSecurity.sanitizeOrgSlug(rawOrgInput) : this.getOrg());
    const patInputEl = document.getElementById('targetPat');
    const credential = opts.useActiveSession ? '' : (patInputEl?.value.trim() || '');
    const selectedAuthMode = document.getElementById('authModeSelect')?.value || 'pat';
    const authMode = (selectedAuthMode === 'bearer' || selectedAuthMode === 'pkce') ? 'bearer' : 'pat';

    if (!opts.useActiveSession) {
      if (!org && !credential) {
        document.getElementById('targetOrg')?.focus();
        return this.showModal('Please enter a valid Organization Name and Access Credential.');
      }
      if (!org) {
        document.getElementById('targetOrg')?.focus();
        return this.showModal('Please enter a valid Azure DevOps Organization Name (alphanumeric and hyphens only).');
      }
      if (!credential) {
        patInputEl?.focus();
        return this.showModal('Please enter your Personal Access Token (PAT) or Microsoft Entra ID Bearer token.');
      }
    }

    // Remember ONLY non-secret organization slug; NEVER persist PAT/tokens
    localStorage.removeItem('ado_pat');
    localStorage.removeItem('ado_saved');
    if (document.getElementById('chkRememberCreds')?.checked) {
      localStorage.setItem('ado_org', org);
    } else {
      localStorage.removeItem('ado_org');
    }

    const btn = document.getElementById('btnConnect');
    if (btn) {
      btn.innerHTML = `<span class="pulse-dot pulse-blue"></span> Authenticating...`;
      btn.disabled = true;
    }

    try {
      if (!opts.useActiveSession && window.AzdoSecurity?.AuthManager) {
        window.AzdoSecurity.AuthManager.setSession({ org, token: credential, authType: authMode });
      }
      const auth = this.getAuthHeader();

      // 1. Resolve Authenticated Identity
      this.currentUser = await this.getAuthenticatedUser(org, auth);
      if (!this.currentUser || !this.currentUser.id) {
        const reason = this.lastAuthError ? ` (${this.lastAuthError})` : '';
        const looksLikeJwt = /^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(credential);
        const modeHint = (authMode === 'pat' && looksLikeJwt)
          ? ' You entered a Microsoft Entra ID JWT token while "Personal Access Token" is selected — switch "2. Authentication Method" to "Microsoft Entra ID OAuth Bearer Token".'
          : ' Please verify your token (not expired/revoked) and organization name.';
        throw new Error(`Unable to verify authenticated Azure DevOps identity${reason}.${modeHint}`);
      }
      this.recordOrgInHistory(org);
      const userName = this.currentUser.displayName || 'User';

      // Scrub credential from DOM input immediately after establishing in-memory session
      if (patInputEl) patInputEl.value = '';

      // 2. Discover All Projects in Organization
      const data = await this.fetchAdo(org, '_apis/projects?api-version=7.1-preview.1&$top=500', auth);
      const allProjects = (data.value || []).sort((a, b) => a.name.localeCompare(b.name));

      // 3. Verify Organization Administrator privileges
      this.setStatus(`Verifying administrative privileges for ${userName}...`, 'info');
      const isOrgAdmin = await this.isOrganizationAdministrator(org, auth, this.currentUser);
      this.isOrgAdmin = isOrgAdmin;
      if (this.currentUser) this.currentUser.isOrgAdmin = isOrgAdmin;

      let projects = [];
      if (isOrgAdmin) {
        this.cachedProjects = allProjects;
        projects = allProjects;
      } else {
        this.setStatus(`Resolving provided projects for ${userName}...`, 'info');
        this.cachedProjects = await this.resolveAuthorizedProjects(org, auth, allProjects, this.currentUser);
        projects = this.cachedProjects;
      }

      // 4. Populate Project Select with escaped authorized projects
      const select = document.getElementById('projectSelect');
      if (select) {
        if (projects.length > 0) {
          select.innerHTML = '<option value="">-- Choose Project --</option>' +
            projects.map(p => `<option value="${this.escapeHtml(p.name)}">${this.escapeHtml(p.name)}</option>`).join('');
          select.disabled = false;
        } else {
          select.innerHTML = '<option value="">-- No Authorized Projects --</option>';
          select.disabled = true;
        }
        this.syncAllProjectDropdowns();
      }

      this.populateDashboardProjectMenu();

      const orgCrumb = document.getElementById('suiteBreadcrumbOrg');
      if (orgCrumb) orgCrumb.textContent = `dev.azure.com/${org}`;

      const orgCode = document.getElementById('portalOrgCode');
      if (orgCode) orgCode.textContent = `dev.azure.com/${org}`;

      const connText = document.getElementById('suiteConnectionText');
      if (connText) {
        const safeUser = this.escapeHtml(userName);
        if (isOrgAdmin) {
          connText.innerHTML = `<span class="portal-role-tag org-admin-tag" title="Organization Administrator: Full access to all projects">👑 Org Admin</span> ${safeUser} (${projects.length} Projects)`;
        } else {
          connText.innerHTML = `<span class="portal-role-tag user-tag" title="Project Member: Access restricted to assigned projects">👤 Member</span> ${safeUser} (${projects.length} Assigned Project${projects.length === 1 ? '' : 's'})`;
        }
      }

      this.goToScreen(3);
      this.switchView('dashboard');
      if (window.DashboardModule) window.DashboardModule.reset();

      if (isOrgAdmin) {
        this.setStatus(`Authenticated as ${userName} (Organization Administrator). All ${projects.length} organization project${projects.length === 1 ? '' : 's'} are accessible.`, 'success');
      } else if (projects.length === 0) {
        this.setStatus(`Access Notice: No assigned project memberships found for ${userName}. Please contact your organization administrator to be added as a project member.`, 'warning');
      } else {
        this.setStatus(`Authenticated as ${userName}. Found ${projects.length} assigned project${projects.length === 1 ? '' : 's'}. Only projects provided to your account are accessible.`, 'success');
      }

      if (opts.hostProject && select && projects.some(p => p.name === opts.hostProject)) {
        select.value = opts.hostProject;
        await this.handleProjectSelect();
      } else if (projects.length === 1 && select) {
        select.value = projects[0].name;
        await this.handleProjectSelect();
      }
    } catch (e) {
      window.AzdoSecurity?.AuthManager?.clearSession('auth_failed');
      this.showModal(`Azure DevOps Authentication Error: ${e.message}`);
    } finally {
      if (btn) {
        btn.innerHTML = `Connect Workspace <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="5" y1="12" x2="19" y2="12"></line><polyline points="12 5 19 12 12 19"></polyline></svg>`;
        btn.disabled = false;
      }
    }
  },

  syncAllProjectDropdowns(project) {
    const topSelect = document.getElementById('projectSelect');
    if (!topSelect) return;
    const currentVal = project !== undefined ? project : topSelect.value;
    const moduleSelectIds = [
      'repoModProjectSelect',
      'policyProjectSelect',
      'prProjectSelect',
      'accessProjectSelect',
      'activityProjectSelect',
      'pipelineProjectSelect',
      'wiProjectSelect',
      'agentPoolProjectSelect',
      'scProjectSelect'
    ];
    moduleSelectIds.forEach(id => {
      const el = document.getElementById(id);
      if (el) {
        el.innerHTML = topSelect.innerHTML;
        el.value = currentVal;
      }
    });

    const execScope = document.getElementById('execScopeSelect');
    if (execScope) {
      const projects = (this.cachedProjects || []).map(p => p.name).filter(Boolean);
      if (projects.length > 0) {
        execScope.innerHTML =
          '<option value="">-- Choose Project / Scope --</option>' +
          projects.map(p => `<option value="${this.escapeHtml(p)}">${this.escapeHtml(p)}</option>`).join('') +
          '<option value="org">All Authorized Projects (Organization-Wide)</option>';
        execScope.value = (currentVal && projects.includes(currentVal)) ? currentVal : '';
      }
    }
  },

  async handleProjectSelect() {
    const project = document.getElementById('projectSelect')?.value || '';

    // Security check: Verify project authorization before proceeding
    if (project && !this.isUserAuthorizedForProject(project)) {
      this.showModal(`Access Denied: You are not an authorized member of project "${project}". You only have permission to view projects you are assigned to.`);
      const select = document.getElementById('projectSelect');
      if (select) select.value = this.cachedProjects[0]?.name || '';
      return;
    }

    window.AzdoSecurity?.ServiceHitTracker?.setActiveProject(project);
    if (window.AppServicesModule) {
      window.AppServicesModule.userSelectedAll = false;
      window.AppServicesModule.filters.project = project || 'all';
      const appSvcProjFilter = document.getElementById('appSvcProjectFilter');
      if (appSvcProjFilter && project && Array.from(appSvcProjFilter.options).some(o => o.value === project)) {
        appSvcProjFilter.value = project;
      }
    }

    const activeLabel = document.getElementById('activeProjectLabel');
    if (activeLabel) activeLabel.textContent = project || 'Select Project';

    const projCrumb = document.getElementById('suiteBreadcrumbProject');
    if (projCrumb) projCrumb.textContent = project || 'Overview';

    // Sync dashboard team name header
    const teamNameEl = document.getElementById('azDashTeamName');
    if (teamNameEl) teamNameEl.textContent = project ? `${project} Team` : 'Select a Project';

    this.syncAllProjectDropdowns(project);
    this.populateDashboardProjectMenu();

    if (!project) {
      if (window.DashboardModule) window.DashboardModule.reset();
      this.setStatus('Please select an Azure DevOps Project from the dropdown above.', 'info');
      return;
    }

    this.setStatus(`Active Project set to: ${project}`, 'info');

    // Pre-fetch repos for the selected project
    try {
      const auth = this.getAuthHeader();
      const data = await this.fetchAdo(this.getOrg(), `${encodeURIComponent(project)}/_apis/git/repositories?api-version=7.1-preview.1`, auth);
      this.cachedRepos = data.value || [];
      this.cachedRepos.sort((a, b) => a.name.localeCompare(b.name));

      const repoOptions = '<option value="">-- Choose Repository --</option>' +
        '<option value="-- All Repositories --">-- All Repositories --</option>' +
        this.cachedRepos.map(r => `<option value="${this.escapeHtml(r.name)}">${this.escapeHtml(r.name)}</option>`).join('');
      ['repoSelect', 'repoModRepoSelect', 'policyRepoFilterSelect', 'policyRepoSelect', 'prRepoFilterSelect', 'prRepoSelect'].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
          el.innerHTML = repoOptions;
          el.value = '';
        }
      });
    } catch (err) {
      console.warn('Repository caching notice:', err);
    }

    // Reset data tables to placeholder prompts for the newly selected project
    this.resetTablePlaceholders();
    window.ExecutiveModule?.reset?.();

    // Switch view without force reloading other modules
    this.switchView(this.currentView, false);

    // If currently on Dashboard or DevSecOps view, immediately refresh for the newly selected project (Executive waits for Run Executive Report)
    if (this.currentView === 'dashboard') {
      await this.execDashboardFetch();
    } else if (this.currentView === 'devsecops') {
      await this.execDevSecOpsFetch();
    }
  },

  handleProjectChange(project) {
    const topSelect = document.getElementById('projectSelect');
    if (topSelect && project) {
      topSelect.value = project;
    }
    this.handleProjectSelect();
  },

  resetTablePlaceholders() {
    ['repoSelect', 'repoModRepoSelect', 'policyRepoFilterSelect', 'policyRepoSelect', 'prRepoFilterSelect', 'prRepoSelect'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });

    // Reset KPI summary cards to placeholder
    const allCardValueIds = [
      'kpi-1-val', 'kpi-2-val', 'kpi-3-val', 'kpi-4-val', 'kpi-5-val',
      'repoValTotalRepos', 'repoValTotalBranches', 'repoValActiveBranches', 'repoValProtectedBranches', 'repoValDefaultBranch',
      'polValTotal', 'polValActive', 'polValInactive', 'polValProtected', 'polValUnprotected',
      'policyValTotal', 'policyValActive', 'policyValInactive', 'policyValProtectedBranches', 'policyValUnprotectedBranches',
      'prValTotal', 'prValActive', 'prValCompleted', 'prValAbandoned', 'prValDraft',
      'pipeValTotal', 'pipeValSucceeded', 'pipeValFailed', 'pipeValRunning', 'pipeValCanceled', 'pipeValQueued',
      'poolValTotalPools', 'poolValTotalAgents', 'poolValOnline', 'poolValOffline', 'poolValBusy', 'poolValIdle',
      'poolValOnlineAgents', 'poolValOfflineAgents', 'poolValBusyAgents', 'poolValIdleAgents',
      'scValTotal', 'scValActive', 'scValDisabled', 'scValExpired', 'scValAttention',
      'accValTotalGroups', 'accValTotalUsers', 'accValAdmins', 'accValContrib', 'accValReaders', 'accValReview',
      'accessValTotalGroups', 'accessValTotalUsers', 'accessValAdmins', 'accessValContributors', 'accessValReaders', 'accessValReview',
      'actValTotalCommits', 'actValContributors', 'actValToday', 'actValThisWeek', 'actValThisMonth', 'actValActiveRepos',
      'wiValTotal', 'wiValNew', 'wiValActive', 'wiValResolved', 'wiValClosed', 'wiValBlocked'
    ];
    allCardValueIds.forEach(id => {
      const el = document.getElementById(id);
      if (el) el.textContent = '—';
    });

    // Reset chip pills
    const allChipIds = [
      'repoChipActiveRepos', 'repoChipScopeBranch', 'repoChipActiveCount', 'repoChipStaleCount', 'repoChipProtectedCount', 'repoChipUnprotectedCount',
      'policyChipScope', 'policyChipBlocking', 'policyChipInactive', 'policyChipProtectedRatio', 'policyChipUnprotectedRatio',
      'prChipTotalScope', 'prChipActive', 'prChipCompleted', 'prChipAbandoned', 'prChipDraft'
    ];
    allChipIds.forEach(id => {
      const el = document.getElementById(id);
      if (el) el.textContent = '—';
    });

    if (window.RepoModule) {
      window.RepoModule.branches = [];
      window.RepoModule.filteredBranches = [];
      window.RepoModule.prs = [];
      window.RepoModule.filteredPrs = [];
      window.RepoModule.policies = [];
      window.RepoModule.filteredPolicies = [];
      window.RepoModule.currentRepoLabel = '';
      window.RepoModule.currentPat = '';
      window.RepoModule.staleBranchesCount = 0;
      window.RepoModule.activePrsCount = 0;
      window.RepoModule.completedPrsCount = 0;
    }

    const setHtml = (id, html) => {
      const el = document.getElementById(id);
      if (el) el.innerHTML = html;
    };

    setHtml('branchesTableBody', `
      <tr>
        <td colspan="8" style="padding: 40px 16px; text-align: center; color: var(--text-muted); font-size: 13px;">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 28px; height: 28px; margin: 0 auto 10px; display: block; color: var(--azure-blue);"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
          Select a repository scope and click <strong>"Inspect Repositories"</strong> button above to load branch details.
        </td>
      </tr>
    `);

    setHtml('policyTableBody', `
      <tr>
        <td colspan="10" style="padding: 40px 16px; text-align: center; color: var(--text-muted); font-size: 13px;">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 28px; height: 28px; margin: 0 auto 10px; display: block; color: var(--azure-blue);"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path></svg>
          Select a repository scope and click <strong>"Inspect Policies"</strong> button above to load branch policies.
        </td>
      </tr>
    `);

    setHtml('repoPrsTableBody', `
      <tr>
        <td colspan="11" style="padding: 40px 16px; text-align: center; color: var(--text-muted); font-size: 13px;">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 28px; height: 28px; margin: 0 auto 10px; display: block; color: var(--azure-blue);"><circle cx="18" cy="18" r="3"></circle><circle cx="6" cy="6" r="3"></circle><path d="M13 6h3a2 2 0 0 1 2 2v7"></path><line x1="6" y1="9" x2="6" y2="21"></line></svg>
          Select a repository scope and click <strong>"Inspect PRs"</strong> button above to load pull requests.
        </td>
      </tr>
    `);

    setHtml('accessTableBody', `
      <tr>
        <td colspan="8" style="padding: 40px 16px; text-align: center; color: var(--text-muted); font-size: 13px;">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 28px; height: 28px; margin: 0 auto 10px; display: block; color: var(--azure-blue);"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle></svg>
          Specify a user query (or leave blank for all) and click <strong>"Scan Members"</strong> button above to load permissions.
        </td>
      </tr>
    `);

    setHtml('userCommitsTableBody', `
      <tr>
        <td colspan="8" style="padding: 40px 16px; text-align: center; color: var(--text-muted); font-size: 13px;">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 28px; height: 28px; margin: 0 auto 10px; display: block; color: var(--azure-blue);"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline></svg>
          Enter a user email and timeframe, then click <strong>"Search Activity"</strong> button above to load commit history.
        </td>
      </tr>
    `);

    setHtml('userPrTableBody', `
      <tr>
        <td colspan="5" style="padding: 24px 16px; text-align: center; color: var(--text-muted); font-size: 12px;">
          No pull request activity loaded. Click <strong>"Search Activity"</strong> button above to inspect.
        </td>
      </tr>
    `);

    setHtml('pipelineTableBody', `
      <tr>
        <td colspan="8" style="padding: 40px 16px; text-align: center; color: var(--text-muted); font-size: 13px;">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 28px; height: 28px; margin: 0 auto 10px; display: block; color: var(--azure-blue);"><polygon points="5 3 19 12 5 21 5 3"></polygon></svg>
          Select your Runs Scope and click <strong>"Fetch Runs"</strong> button above to load pipeline details.
        </td>
      </tr>
    `);

    setHtml('workItemsTableBody', `
      <tr>
        <td colspan="11" style="padding: 40px 16px; text-align: center; color: var(--text-muted); font-size: 13px;">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 28px; height: 28px; margin: 0 auto 10px; display: block; color: var(--azure-blue);"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline></svg>
          Specify an assigned user (or leave blank for all) and click <strong>"Query Work Items"</strong> button above to load backlog items.
        </td>
      </tr>
    `);

    setHtml('agentPoolsTableBody', `
      <tr>
        <td colspan="7" style="padding: 40px 16px; text-align: center; color: var(--text-muted); font-size: 13px;">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 28px; height: 28px; margin: 0 auto 10px; display: block; color: var(--azure-blue);"><rect x="2" y="2" width="20" height="8" rx="2" ry="2"></rect><rect x="2" y="14" width="20" height="8" rx="2" ry="2"></rect></svg>
          Select a pool type and click <strong>"Scan Agent Pools"</strong> button above to load agent pools & queues.
        </td>
      </tr>
    `);

    setHtml('agentsDetailTableBody', `
      <tr>
        <td colspan="8" style="padding: 40px 16px; text-align: center; color: var(--text-muted); font-size: 13px;">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 28px; height: 28px; margin: 0 auto 10px; display: block; color: var(--azure-blue);"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 14 14"></polyline></svg>
          Click any Agent Pool row above to load its individual agents & status.
        </td>
      </tr>
    `);

    setHtml('serviceConnectionsTableBody', `
      <tr>
        <td colspan="9" style="padding: 40px 16px; text-align: center; color: var(--text-muted); font-size: 13px;">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 28px; height: 28px; margin: 0 auto 10px; display: block; color: var(--azure-blue);"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path></svg>
          Select a service type and click <strong>"Scan Endpoints"</strong> button above to load service connections.
        </td>
      </tr>
    `);

    [
      'seeMoreRepoContainer',
      'seeMoreRepoPrsContainer',
      'seeMoreAccessContainer',
      'seeMoreCommitsContainer',
      'seeMorePipelinesContainer',
      'seeMoreWorkItemsContainer',
      'seeMoreAgentPoolsContainer',
      'seeMoreServiceConnectionsContainer'
    ].forEach(id => document.getElementById(id)?.classList.add('hidden'));

    ['kpi-1-val', 'kpi-2-val', 'kpi-3-val', 'kpi-4-val', 'kpi-5-val'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.textContent = '-';
    });

    const projCrumb = document.getElementById('suiteBreadcrumbProject');
    if (projCrumb) {
      projCrumb.textContent = 'Overview';
    }
    const orgCrumb = document.getElementById('suiteBreadcrumbOrg');
    if (orgCrumb) {
      orgCrumb.textContent = 'dev.azure.com';
    }
    const activeLabel = document.getElementById('activeProjectLabel');
    if (activeLabel) {
      activeLabel.textContent = 'Select Project';
    }
    const teamNameEl = document.getElementById('azDashTeamName');
    if (teamNameEl) {
      teamNameEl.textContent = 'Select a Project';
    }
  },

  switchView(viewKey, forceReload = false) {
    this.currentView = viewKey;
    const config = this.viewConfigs[viewKey] || this.viewConfigs.dashboard;

    // Update Sidebar active state
    document.querySelectorAll('.portal-sidebar .nav-item').forEach(item => {
      item.classList.toggle('active', item.dataset.view === viewKey);
    });

    // Update Page Header & Card Header
    const pageTitle = document.getElementById('portalPageTitle');
    const pageSubtitle = document.getElementById('portalPageSubtitle');
    const cardTitle = document.getElementById('cardTabTitle');
    const activePath = document.getElementById('portalActivePath');

    const project = document.getElementById('projectSelect')?.value || '';
    const org = this.getOrg() || 'dev.azure.com';

    if (pageTitle) pageTitle.textContent = config.title;
    if (pageSubtitle) pageSubtitle.textContent = config.subtitle;
    if (cardTitle) cardTitle.textContent = config.cardTitle;
    if (activePath) {
      activePath.textContent = project ? `/dev.azure.com/${org}/${project}/${viewKey}` : `/dev.azure.com/${org}/${viewKey}`;
    }

    // Update Step 5 substep filters
    const filterContainer = document.getElementById('step5Container');
    if (filterContainer) {
      if (config.substepId) {
        filterContainer.classList.remove('hidden');
        ['substepRepo', 'substepPolicies', 'substepPrs', 'substepAccess', 'substepActivity', 'substepPipelines', 'substepWorkItems', 'substepAgentPools', 'substepServiceConnections'].forEach(id => {
          document.getElementById(id)?.classList.toggle('hidden', id !== config.substepId);
        });
      } else {
        filterContainer.classList.add('hidden');
      }
    }

    // Show corresponding section in main dashboard
    const allViews = [
      'view-dashboard',
      'view-executive',
      'view-devsecops',
      'view-appservices',
      'view-repositories',
      'view-policies',
      'view-prs',
      'view-access',
      'view-activity',
      'view-pipelines',
      'view-workitems',
      'view-agentpools',
      'view-serviceconnections'
    ];

    allViews.forEach(id => {
      document.getElementById(id)?.classList.toggle('hidden', id !== `view-${viewKey}`);
    });

    // Refresh KPI strip specifically for Repositories & Branches if repo data is present
    if (viewKey === 'repositories') {
      if (window.RepoModule && typeof window.RepoModule.updateKpis === 'function' && window.RepoModule.branches && window.RepoModule.branches.length > 0) {
        window.RepoModule.updateKpis();
      }
    }

    // Auto-load dashboard overview whenever switching to dashboard view if project is selected
    if (viewKey === 'dashboard' && project) {
      if (!window.DashboardModule || window.DashboardModule.currentProject !== project) {
        this.execDashboardFetch();
      }
    }

    // Keep Executive KPIs cleared when navigating until user clicks Run Executive Report
    if (viewKey === 'executive') {
      const execScopeVal = document.getElementById('execScopeSelect')?.value || '';
      const lastRep = window.ExecutiveModule?.lastReport;
      const expectedScope = execScopeVal === 'org' ? 'org' : 'project';
      const loadedProj = lastRep?.projects?.[0]?.project || '';
      if (lastRep && (lastRep.scope !== expectedScope || (expectedScope === 'project' && (!execScopeVal || loadedProj !== execScopeVal)))) {
        window.ExecutiveModule?.reset?.();
      }
    }

    // Auto-load DevSecOps posture on first visit or when active project differs
    if (viewKey === 'devsecops' && project && window.AzdoSecurity?.AuthManager?.isAuthenticated?.()) {
      const loadedSecProj = window.DevSecOpsModule?.lastSummary?.project || '';
      if (loadedSecProj !== project) {
        this.execDevSecOpsFetch();
      }
    }

    // Bind and auto-load App Services view when user navigates to it
    if (viewKey === 'appservices') {
      const appSvcMod = window.AppServicesModule;
      appSvcMod?.initEvents?.();
      appSvcMod?.updateArmAuthStatusBanner?.();
      if (this.cachedProjects?.length) {
        appSvcMod?.populateProjectFilterOptions?.(this.cachedProjects.map(p => p.name));
      }
      if (appSvcMod && !appSvcMod.userSelectedAll && project) {
        appSvcMod.filters.project = project;
        const projFilter = document.getElementById('appSvcProjectFilter');
        if (projFilter && Array.from(projFilter.options).some(o => o.value === project)) {
          projFilter.value = project;
        }
      }
      const targetScope = (appSvcMod?.userSelectedAll || !project)
        ? 'all'
        : (appSvcMod?.filters?.project && appSvcMod.filters.project !== 'all' ? appSvcMod.filters.project : project);
      if ((project || this.cachedProjects?.length) && appSvcMod && appSvcMod.fetchedScopeKey !== targetScope && appSvcMod.fetchedScopeKey !== 'all') {
        this.execAppServicesFetch();
      } else if (appSvcMod && appSvcMod.fetchedScopeKey === 'all') {
        appSvcMod.applyFiltersAndRender();
      }
    }

    // Trigger auto-fetch if project is selected and forceReload is true
    if (project && forceReload) {
      this.triggerActiveInspect();
    }
  },

  validateProjectSelection() {
    const project = document.getElementById('projectSelect')?.value;
    if (!project) {
      this.showModal('Please select an Azure DevOps Project first using the Project selector.');
      return null;
    }
    if (!this.isUserAuthorizedForProject(project)) {
      this.showModal(`Access Denied: You are not an authorized member of project "${project}". You only have permission to view projects you are assigned to.`);
      return null;
    }
    return project;
  },

  triggerActiveInspect() {
    const project = this.validateProjectSelection();
    if (!project) return;

    switch (this.currentView) {
      case 'repositories':
        return this.execRepoInspect('repositories');
      case 'policies':
        return this.execRepoInspect('policies');
      case 'prs':
        return this.execRepoInspect('prs');
      case 'access':
        return this.execAccessFetch();
      case 'activity':
        return this.execActivityFetch();
      case 'pipelines':
        return this.execPipelineFetch();
      case 'workitems':
        return this.execWorkItemsFetch();
      case 'agentpools':
        return this.execAgentPoolsFetch();
      case 'serviceconnections':
        return this.execServiceConnectionsFetch();
      case 'dashboard':
        return this.execDashboardFetch();
      case 'executive':
        return this.execExecutiveFetch();
      case 'devsecops':
        return this.execDevSecOpsFetch();
      case 'appservices':
        return this.execAppServicesFetch();
    }
  },

  async execRepoInspect(targetView = null) {
    const project = this.validateProjectSelection();
    if (!project) return;

    const view = targetView || this.currentView || 'repositories';

    if (view === 'policies') {
      const repoInput = document.getElementById('policyRepoFilterSelect')?.value || document.getElementById('policyRepoSelect')?.value || '';
      if (!repoInput) {
        this.showModal('Please select a Repository Scope (e.g. "-- All Repositories --" or a specific repository) before inspecting Branch Policies.');
        return;
      }
      try {
        this.setStatus(`Inspecting branch policies for ${repoInput}...`, 'info');
        await window.RepoModule.inspectPolicies(
          this.getOrg(),
          project,
          '',
          repoInput,
          this.cachedRepos
        );
        this.setStatus(`Branch policies loaded successfully for ${repoInput}.`, 'success');
      } catch (e) { this.setStatus(e.message, 'error', () => this.execRepoInspect(view)); }
    } else if (view === 'prs') {
      const repoInput = document.getElementById('prRepoFilterSelect')?.value || document.getElementById('prRepoSelect')?.value || '';
      if (!repoInput) {
        this.showModal('Please select a Repository Scope (e.g. "-- All Repositories --" or a specific repository) before inspecting Pull Requests.');
        return;
      }
      try {
        this.setStatus(`Inspecting pull requests for ${repoInput}...`, 'info');
        await window.RepoModule.inspectPrs(
          this.getOrg(),
          project,
          '',
          repoInput,
          this.cachedRepos
        );
        this.setStatus(`Pull requests loaded successfully for ${repoInput}.`, 'success');
      } catch (e) { this.setStatus(e.message, 'error', () => this.execRepoInspect(view)); }
    } else {
      const repoInput = document.getElementById('repoSelect')?.value || document.getElementById('repoModRepoSelect')?.value || '';
      if (!repoInput) {
        this.showModal('Please select a Repository Scope (e.g. "-- All Repositories --" or a specific repository) before inspecting Repositories.');
        return;
      }
      try {
        this.setStatus(`Inspecting repository branches for ${repoInput}...`, 'info');
        await window.RepoModule.inspectRepositories(
          this.getOrg(),
          project,
          '',
          repoInput,
          this.cachedRepos
        );
        this.setStatus(`Repository matrix loaded successfully for ${repoInput}.`, 'success');
      } catch (e) { this.setStatus(e.message, 'error', () => this.execRepoInspect(view)); }
    }
  },

  async execAccessFetch() {
    const project = this.validateProjectSelection();
    if (!project) return;
    try {
      this.setStatus('Scanning security groups and identities...', 'info');
      await window.AccessModule.fetch(
        this.getOrg(),
        project,
        '',
        document.getElementById('accessSearchInput')?.value.trim() || document.getElementById('targetAccessUserQuery')?.value.trim() || ''
      );
      this.setStatus('Security groups & permissions loaded successfully.', 'success');
    } catch (e) { this.setStatus(e.message, 'error', () => this.execAccessFetch()); }
  },

  async execActivityFetch() {
    const project = this.validateProjectSelection();
    if (!project) return;
    try {
      this.setStatus('Scanning user activity and commit history...', 'info');
      if (!this.cachedRepos.length) {
        const auth = this.getAuthHeader();
        const data = await this.fetchAdo(this.getOrg(), `${encodeURIComponent(project)}/_apis/git/repositories?api-version=7.1-preview.1`, auth);
        this.cachedRepos = data.value || [];
      }
      await window.ActivityModule.fetch(
        this.getOrg(),
        project,
        '',
        document.getElementById('activitySearchInput')?.value.trim() || document.getElementById('targetUserQuery')?.value.trim() || '',
        parseInt(document.getElementById('userTimeframeDays')?.value || '90', 10),
        this.cachedRepos
      );
      this.setStatus('User commit activity and PRs loaded.', 'success');
    } catch (e) { this.setStatus(e.message, 'error', () => this.execActivityFetch()); }
  },

  async execPipelineFetch() {
    const project = this.validateProjectSelection();
    if (!project) return;
    try {
      this.setStatus('Fetching pipeline runs & linked release deployments...', 'info');
      await window.PipelineModule.fetch(
        this.getOrg(),
        project,
        '',
        document.getElementById('pipelineRunsTop')?.value || '50',
        document.getElementById('pipelineDeploymentFilter')?.value || 'all'
      );
      this.setStatus('Pipeline build & release deployment metrics loaded.', 'success');
    } catch (e) { this.setStatus(e.message, 'error', () => this.execPipelineFetch()); }
  },

  async execWorkItemsFetch() {
    const project = this.validateProjectSelection();
    if (!project) return;
    try {
      this.setStatus('Querying work items with WIQL engine...', 'info');
      await window.WorkItemModule.fetch(
        this.getOrg(),
        project,
        '',
        document.getElementById('targetWorkItemUser')?.value.trim() || ''
      );
      this.setStatus('Work items & backlog status loaded.', 'success');
    } catch (e) { this.setStatus(e.message, 'error', () => this.execWorkItemsFetch()); }
  },

  async execAgentPoolsFetch() {
    const project = this.validateProjectSelection();
    if (!project) return;
    try {
      this.setStatus('Scanning agent pools & queues for project...', 'info');
      await window.AgentPoolModule.fetch(
        this.getOrg(),
        project,
        '',
        document.getElementById('agentPoolTypeSelect')?.value || 'all'
      );
      this.setStatus('Agent pools & infrastructure telemetry loaded.', 'success');
    } catch (e) { this.setStatus(e.message, 'error', () => this.execAgentPoolsFetch()); }
  },

  async execServiceConnectionsFetch() {
    const project = this.validateProjectSelection();
    if (!project) return;
    try {
      this.setStatus('Scanning service connections & endpoints for project...', 'info');
      await window.ServiceConnectionModule.fetch(
        this.getOrg(),
        project,
        '',
        document.getElementById('scTypeSelect')?.value || 'all',
        document.getElementById('scSearchInput')?.value.trim() || document.getElementById('targetScQuery')?.value.trim() || ''
      );
      this.setStatus('Service connections & cloud integrations loaded.', 'success');
    } catch (e) { this.setStatus(e.message, 'error', () => this.execServiceConnectionsFetch()); }
  },

  async execExecutiveFetch() {
    const rawScope = document.getElementById('execScopeSelect')?.value || '';
    if (!rawScope) {
      return this.showModal('Please select a Project or Organization-Wide Scope first before clicking Run Executive Report.');
    }
    const scope = rawScope === 'org' ? 'org' : 'project';
    const project = scope === 'org'
      ? (document.getElementById('projectSelect')?.value || this.cachedProjects[0]?.name || '')
      : (rawScope !== 'project' ? rawScope : this.validateProjectSelection());
    if (!project && scope !== 'org') return;
    const daysVal = document.getElementById('execDaysSelect')?.value || '30';
    const customFrom = daysVal === 'custom' ? (document.getElementById('execDateFrom')?.value || null) : null;
    const customTo = daysVal === 'custom' ? (document.getElementById('execDateTo')?.value || null) : null;
    try {
      this.setStatus('Computing Executive DORA & governance telemetry...', 'info');
      await window.ExecutiveModule.fetch(this.getOrg(), project, scope, daysVal === 'custom' ? 30 : daysVal, customFrom, customTo);
      this.setStatus('Executive Intelligence report generated.', 'success');
    } catch (e) { this.setStatus(e.message, 'error', () => this.execExecutiveFetch()); }
  },

  async execDevSecOpsFetch() {
    const project = this.validateProjectSelection();
    if (!project) return;
    try {
      this.setStatus('Running DevSecOps security posture audit...', 'info');
      await window.DevSecOpsModule.fetch(this.getOrg(), project);
      this.setStatus('DevSecOps security audit completed.', 'success');
    } catch (e) { this.setStatus(e.message, 'error', () => this.execDevSecOpsFetch()); }
  },

  async execAppServicesFetch() {
    const selectedTopProject = document.getElementById('projectSelect')?.value || '';
    const mod = window.AppServicesModule;
    const allProjectNames = (this.cachedProjects || []).map(p => p.name).filter(Boolean);
    const useAll = !!(mod?.userSelectedAll || !selectedTopProject);
    const targetProject = useAll
      ? (selectedTopProject || allProjectNames[0] || '')
      : (mod?.filters?.project && mod.filters.project !== 'all' && allProjectNames.includes(mod.filters.project)
        ? mod.filters.project
        : (selectedTopProject || allProjectNames[0] || ''));

    if (!targetProject && !allProjectNames.length) {
      return this.showModal('Please connect to an Azure DevOps organization first.');
    }
    const scopeProjects = useAll ? this.cachedProjects : (targetProject ? [targetProject] : this.cachedProjects);
    try {
      this.setStatus(useAll
        ? 'Discovering all authorized projects Azure App Services, Databases & Monitor telemetry...'
        : `Discovering ${targetProject} Azure App Services, Databases & Monitor telemetry...`, 'info');
      await mod.fetch(this.getOrg(), targetProject, scopeProjects, {
        allProjectsList: allProjectNames,
        syncSelectedProject: !useAll
      });
      this.setStatus(useAll ? 'All Projects App Services & Databases loaded.' : `${targetProject} App Services & Databases loaded.`, 'success');
    } catch (e) { this.setStatus(e.message, 'error', () => this.execAppServicesFetch()); }
  },

  async execDashboardFetch() {
    const project = document.getElementById('projectSelect')?.value;
    if (!project) {
      if (window.DashboardModule) window.DashboardModule.reset();
      this.setStatus('Please select an Azure DevOps Project from the dropdown above to load the Dashboard.', 'warning');
      return;
    }
    if (!this.isUserAuthorizedForProject(project)) {
      if (window.DashboardModule) window.DashboardModule.reset();
      this.setStatus(`Access Denied: You are not an authorized member of project "${project}".`, 'error');
      return;
    }
    try {
      this.setStatus('Loading Azure DevOps Widget Dashboard...', 'info');
      await window.DashboardModule.init(
        this.getOrg(),
        project,
        ''
      );
      this.setStatus('Azure DevOps Widget Dashboard loaded successfully.', 'success');
    } catch (e) { this.setStatus(e.message, 'error', () => this.execDashboardFetch()); }
  },

  renderChart(labels, values, label) {
    this.currentData = { labels, values, label };
    const chartCanvas = document.getElementById('analyticsChart');
    if (!chartCanvas) return;
    const ctx = chartCanvas.getContext('2d');
    if (this.chart) this.chart.destroy();

    const isDark = this.currentTheme === 'dark';
    const isPie = this.chartType === 'pie';

    const executivePalette = ['#0078d4', '#107c10', '#0284c7', '#7c3aed', '#ea580c', '#d13438', '#059669', '#64748b'];
    const textColor = isDark ? '#94a3b8' : '#475569';
    const gridColor = isDark ? 'rgba(40, 54, 72, 0.4)' : 'rgba(203, 213, 225, 0.5)';

    this.chart = new Chart(ctx, {
      type: this.chartType,
      data: {
        labels: labels.length ? labels : ['No Data'],
        datasets: [{
          label,
          data: values.length ? values : [0],
          backgroundColor: isPie ? executivePalette : '#0078d4',
          borderColor: isPie ? (isDark ? '#16202b' : '#ffffff') : '#005a9e',
          borderWidth: isPie ? 2 : 1,
          borderRadius: 4
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            display: isPie,
            labels: { color: textColor, font: { family: 'Segoe UI', size: 11.5, weight: '600' } }
          }
        },
        scales: isPie ? {} : {
          x: {
            grid: { color: gridColor },
            ticks: {
              color: textColor,
              maxRotation: 20,
              minRotation: 15,
              font: { family: 'Segoe UI', size: 11, weight: '600' }
            }
          },
          y: {
            beginAtZero: true,
            grid: { color: gridColor },
            ticks: {
              color: textColor,
              stepSize: 1,
              font: { family: 'Segoe UI', size: 11, weight: '600' }
            }
          }
        }
      }
    });
  },

  exportAccessXLSX() {
    if (!window.AccessModule?.items || !window.AccessModule.items.length) {
      alert('No permissions data available to export.');
      return;
    }
    const safeCell = (val) => window.AzdoSecurity ? window.AzdoSecurity.sanitizeCsvCell(val) : String(val ?? '');
    const exportData = window.AccessModule.items.map(r => ({
      'Project': safeCell(r.ProjectName),
      'Security Group Name': safeCell(r.GroupName),
      'Role': safeCell(r.GroupRole),
      'Group Type': safeCell(r.GroupType),
      'Total Members': r.MembersCount || 0,
      'Members': safeCell(r.MembersStr),
      'Assigned Permissions': safeCell(r.Permissions)
    }));

    if (window.XLSX) {
      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.json_to_sheet(exportData);
      XLSX.utils.book_append_sheet(wb, ws, 'Permissions');
      XLSX.writeFile(wb, `${(document.getElementById('projectSelect')?.value || 'Project').replace(/[^a-zA-Z0-9_-]/g, '_')}_Permissions.xlsx`);
    } else if (window.AzdoExport?.downloadXlsx) {
      const headers = ['Project', 'Security Group Name', 'Role', 'Group Type', 'Total Members', 'Members', 'Assigned Permissions'];
      const rows = window.AccessModule.items.map(r => [
        r.ProjectName, r.GroupName, r.GroupRole, r.GroupType, r.MembersCount || 0, r.MembersStr || '', r.Permissions || ''
      ]);
      window.AzdoExport.downloadXlsx([{ name: 'Permissions', headers, rows }], `${(document.getElementById('projectSelect')?.value || 'Project').replace(/[^a-zA-Z0-9_-]/g, '_')}_Permissions.xlsx`);
    } else {
      this.exportActiveCSV();
    }
  },

  exportActiveCSV() {
    const rawProject = document.getElementById('projectSelect')?.value || '';
    const cleanProject = (rawProject || 'Organization').replace(/[^a-zA-Z0-9_-]/g, '_');
    const timestamp = new Date().toISOString().slice(0, 10);
    const view = this.currentView || 'repositories';

    const toCsvRow = (arr) => arr.map(val => {
      if (val === undefined || val === null) return '""';
      const safe = window.AzdoSecurity ? window.AzdoSecurity.sanitizeCsvCell(val) : String(val);
      return `"${safe.replace(/"/g, '""')}"`;
    }).join(',');

    let headers = [];
    let rows = [];
    let entityName = 'records';
    let defaultFilename = `AzureDevOps_Export_${cleanProject}_${timestamp}.csv`;

    // 1. REPOSITORIES (BRANCHES) VIEW
    if (view === 'repositories' && window.RepoModule) {
      const list = window.RepoModule.filteredBranches || window.RepoModule.branches || [];
      if (list.length > 0) {
        headers = [
          'BRANCH NAME',
          'REPOSITORY NAME',
          'LATEST COMMIT ID',
          'LATEST COMMIT MESSAGE',
          'COMMIT AUTHOR',
          'COMMIT AUTHOR EMAIL',
          'LAST UPDATED',
          'BRANCH POLICY STATUS',
          'BRANCH STATUS',
          'IS DEFAULT',
          'BRANCH URL',
          'COMMIT URL'
        ];
        rows = list.map(b => [
          b.branch || '',
          b.repo || '',
          b.commitId || '',
          b.msg || '',
          b.author || '',
          b.authorEmail || '',
          b.date ? `${b.date}${b.relativeDate ? ' (' + b.relativeDate + ')' : ''}` : 'N/A',
          b.hasPolicy ? `${(b.policies || []).length} Policy Rules (${b.policySummary || ''})` : 'No Policy',
          b.isStale ? 'Stale (>90d)' : 'Active',
          b.isDefault ? 'Yes' : 'No',
          b.url || '',
          b.commitUrl || ''
        ]);
        entityName = 'branches';
        defaultFilename = `AzureDevOps_Branches_${cleanProject}_${timestamp}.csv`;
      }
    }
    // 2. BRANCH POLICIES VIEW
    else if (view === 'policies' && window.RepoModule) {
      const list = window.RepoModule.filteredPolicies || window.RepoModule.policies || [];
      if (list.length > 0) {
        headers = [
          'PROJECT NAME',
          'REPOSITORY NAME',
          'BRANCH NAME',
          'POLICY TYPE',
          'POLICY ID',
          'ENFORCEMENT',
          'POLICY STATUS',
          'MIN REVIEWER COUNT',
          'REQUIRED BUILD VALIDATION',
          'REQUIRED COMMENT RESOLUTION',
          'LAST UPDATED'
        ];
        rows = list.map(p => [
          p.project || rawProject || '',
          p.repo || '',
          p.branch || '',
          p.policyType || '',
          p.id ? String(p.id) : '',
          p.isBlocking ? 'Blocking (Required)' : 'Optional (Advisory)',
          p.isEnabled ? 'Active' : 'Inactive',
          p.minReviewers !== undefined && p.minReviewers !== null ? String(p.minReviewers) : '-',
          p.hasBuildValidation ? 'Required' : 'No',
          p.requiresCommentResolution ? 'Required' : 'No',
          p.lastUpdated || '-'
        ]);
        entityName = 'policies';
        defaultFilename = `AzureDevOps_BranchPolicies_${cleanProject}_${timestamp}.csv`;
      }
    }
    // 3. PULL REQUESTS VIEW
    else if (view === 'prs' && window.RepoModule) {
      const list = window.RepoModule.filteredPrs || window.RepoModule.prs || [];
      if (list.length > 0) {
        headers = [
          'PR ID',
          'TITLE',
          'REPOSITORY',
          'SOURCE BRANCH',
          'TARGET BRANCH',
          'CREATOR',
          'CREATOR EMAIL',
          'REVIEWERS',
          'STATUS',
          'CREATED DATE',
          'LAST UPDATED',
          'PR URL'
        ];
        rows = list.map(p => [
          p.prId ? `#${p.prId}` : '',
          p.rawTitle || p.title || '',
          p.repo || '',
          p.source || '',
          p.target || '',
          p.creator || '',
          p.creatorEmail || '',
          p.reviewers || '',
          p.status || '',
          p.createdDate || '',
          p.lastUpdated || '',
          p.url || ''
        ]);
        entityName = 'pull requests';
        defaultFilename = `AzureDevOps_PullRequests_${cleanProject}_${timestamp}.csv`;
      }
    }
    // 4. PIPELINES (BUILDS & DEPLOYMENTS) VIEW
    else if (view === 'pipelines' && window.PipelineModule) {
      const list = window.PipelineModule.runs || [];
      if (list.length > 0) {
        headers = [
          'PIPELINE NAME',
          'BUILD NUMBER',
          'BRANCH',
          'TRIGGER',
          'TRIGGERED BY',
          'BUILD STATUS',
          'LINKED RELEASE',
          'CI/CD STATE',
          'BUILD FINISH TIME',
          'DEPLOYMENT FINISH TIME',
          'PIPELINE URL'
        ];
        rows = list.map(r => [
          r.name || '',
          r.buildNumber || '',
          r.branch || '',
          r.trigger || '',
          r.author || '',
          r.buildResult || '',
          r.hasRelease ? `${r.releaseName || ''} (${(r.environments || []).map(e => `${e.name}: ${e.rawStatus}`).join('; ')})` : 'None',
          r.overallStatusLabel || r.overallCicdState || '',
          r.buildFinishTime || '-',
          r.deployFinishTime || '-',
          r.url || ''
        ]);
        entityName = 'pipeline runs';
        defaultFilename = `AzureDevOps_Pipelines_${cleanProject}_${timestamp}.csv`;
      }
    }
    // 5. AGENT POOLS & QUEUES VIEW
    else if (view === 'agentpools' && window.AgentPoolModule) {
      const list = window.AgentPoolModule.pools || [];
      if (list.length > 0) {
        headers = [
          'POOL NAME',
          'POOL ID',
          'POOL TYPE',
          'AUTHOR / CREATOR',
          'AGENTS CAPACITY',
          'AGENT VERSION',
          'HEALTH / STATUS',
          'PROVISIONING'
        ];
        rows = list.map(p => [
          p.name || '',
          p.poolId ? `#${p.poolId}` : (p.id ? `#${p.id}` : ''),
          p.isHosted ? 'Azure Hosted' : 'Self-Hosted',
          p.authorName || p.author || 'Azure System',
          p.isHosted ? 'Elastic Cloud' : `${p.onlineAgentsCount || 0} / ${p.size || 0} Online`,
          p.recentVersion || '-',
          p.isHosted ? 'Hosted Managed' : (p.onlineAgentsCount > 0 ? `${p.onlineAgentsCount} Online` : 'No Agents Online'),
          p.autoProvision ? 'Auto-Provisioned' : 'Manual'
        ]);
        entityName = 'agent pools';
        defaultFilename = `AzureDevOps_AgentPools_${cleanProject}_${timestamp}.csv`;
      }
    }
    // 6. SERVICE CONNECTIONS VIEW
    else if (view === 'serviceconnections' && window.ServiceConnectionModule) {
      const list = window.ServiceConnectionModule.endpoints || [];
      if (list.length > 0) {
        headers = [
          'CONNECTION NAME',
          'CONNECTION ID',
          'CONNECTION TYPE',
          'PROJECT NAME',
          'AUTHOR NAME',
          'AUTHENTICATION TYPE',
          'CONNECTION STATUS',
          'PIPELINE ACCESS',
          'SERVICE PRINCIPAL / APP ID',
          'EXPIRATION DATE',
          'TARGET URL',
          'LAST UPDATED'
        ];
        rows = list.map(c => [
          c.name || '',
          c.id || '',
          c.type || '',
          rawProject || '',
          c.createdBy || c.author || 'Library / System',
          c.scheme || '',
          (c.isReady && !c.isExpired && !c.isDisabled) ? 'Operational / Ready' : 'Action Required / Inactive',
          c.pipelineAccess || 'Unknown',
          c.appId || 'Platform Managed',
          c.expirationDate || 'No Expiration',
          c.url || '',
          c.lastUpdatedDate || 'Synchronized'
        ]);
        entityName = 'service connections';
        defaultFilename = `AzureDevOps_ServiceConnections_${cleanProject}_${timestamp}.csv`;
      }
    }
    // 7. ACCESS & SECURITY GROUPS VIEW
    else if (view === 'access' && window.AccessModule) {
      const list = window.AccessModule.items || [];
      if (list.length > 0) {
        headers = [
          'GROUP NAME',
          'GROUP DESCRIPTION',
          'GROUP ID / DESCRIPTOR',
          'PROJECT NAME',
          'GROUP TYPE',
          'TOTAL MEMBERS',
          'ASSIGNED PERMISSIONS',
          'ACCESS LEVEL'
        ];
        rows = list.map(item => [
          item.GroupName || '',
          item.GroupDescription || '',
          item.GroupDescriptor || '',
          item.ProjectName || rawProject || '',
          item.GroupType || '',
          String(item.MembersCount || 0),
          item.Permissions || '',
          item.GroupRole || ''
        ]);
        entityName = 'access groups';
        defaultFilename = `AzureDevOps_AccessGroups_${cleanProject}_${timestamp}.csv`;
      }
    }
    // 8. USER ACTIVITY & COMMITS VIEW
    else if (view === 'activity' && window.ActivityModule) {
      const list = window.ActivityModule.commits || [];
      if (list.length > 0) {
        headers = [
          'COMMIT ID',
          'COMMIT MESSAGE',
          'AUTHOR NAME',
          'AUTHOR EMAIL',
          'REPOSITORY NAME',
          'BRANCH NAME',
          'COMMIT DATE',
          'COMMIT URL'
        ];
        rows = list.map(c => [
          c.commitId || '',
          c.msg || '',
          c.author || '',
          c.authorEmail || '',
          c.repo || '',
          c.branch || 'main',
          c.date || '',
          c.url || ''
        ]);
        entityName = 'commits';
        defaultFilename = `AzureDevOps_UserActivity_${cleanProject}_${timestamp}.csv`;
      }
    }
    // 9. WORK ITEMS & BACKLOG VIEW
    else if (view === 'workitems' && window.WorkItemModule) {
      const list = window.WorkItemModule.items || [];
      if (list.length > 0) {
        headers = [
          'WORK ITEM ID',
          'TITLE',
          'WORK ITEM TYPE',
          'ASSIGNED TO',
          'STATE',
          'PRIORITY',
          'AREA PATH',
          'ITERATION PATH',
          'CREATED DATE',
          'UPDATED DATE',
          'DUE DATE',
          'WORK ITEM URL'
        ];
        rows = list.map(w => [
          w.id ? `#${w.id}` : '',
          w.title || '',
          w.type || '',
          w.assigned || '',
          w.state || '',
          w.priority !== undefined && w.priority !== null ? String(w.priority) : '',
          w.areaPath || '',
          w.iterationPath || '',
          w.createdDate || '',
          w.updatedDate || '',
          w.dueDate || '',
          w.url || ''
        ]);
        entityName = 'work items';
        defaultFilename = `AzureDevOps_WorkItems_${cleanProject}_${timestamp}.csv`;
      }
    }

    // 9b. EXECUTIVE INSIGHTS VIEW
    else if (view === 'executive' && window.ExecutiveModule?.lastReport?.projects?.length) {
      const list = window.ExecutiveModule.lastReport.projects;
      headers = [
        'PROJECT', 'PERIOD DAYS', 'DEPLOY FREQ (/DAY)', 'MEDIAN LEAD TIME (HRS)', 'CHANGE FAILURE RATE (%)',
        'MTTR (HRS)', 'PIPELINE SUCCESS (%)', 'AVG BUILD DURATION (MIN)', 'WORK ITEMS COMPLETED',
        'POLICY COMPLIANCE (%)', 'SERVICE CONNECTION POSTURE (%)', 'PROJECT HEALTH (%)', 'REPORTED AT'
      ];
      rows = list.map(p => [
        p.project, String(p.periodDays), p.deployFreqPerDay ?? 'Unavailable', p.medianLeadTimeHours ?? 'Insufficient Data',
        p.cfrPct ?? 'Insufficient Data', p.mttrHours ?? 'Insufficient Data', p.pipelineSuccessRatePct ?? 'Insufficient Data',
        p.avgBuildDurationMin ?? 'Unavailable', String(p.completedWiCount), p.policyCompliancePct ?? 'Unavailable',
        p.scPosturePct ?? 'Unavailable', p.healthScore ?? 'Insufficient Data', window.ExecutiveModule.lastReport.generatedAt
      ]);
      entityName = 'executive project reports';
      defaultFilename = `AzureDevOps_ExecutiveInsights_${cleanProject}_${timestamp}.csv`;
    }

    // 9c. DEVSECOPS FINDINGS VIEW
    else if (view === 'devsecops' && window.DevSecOpsModule?.filteredFindings?.length) {
      const list = window.DevSecOpsModule.filteredFindings;
      headers = ['SEVERITY', 'DOMAIN', 'FINDING', 'RESOURCE', 'STATUS', 'SOURCE', 'REMEDIATION'];
      rows = list.map(f => [f.severity, f.domain, f.title, f.resource, f.state, f.source, f.remediation]);
      entityName = 'security findings';
      defaultFilename = `AzureDevOps_DevSecOps_${cleanProject}_${timestamp}.csv`;
    }
    // 9d. AZURE APP SERVICES & DATABASES VIEW
    else if (view === 'appservices' && window.AppServicesModule?.allResources?.length) {
      window.AppServicesModule.exportCsv();
      return;
    }

    // FALLBACK: If no active module dataset was available, extract from visible DOM table
    if (rows.length === 0) {
      const visibleTable = document.querySelector('#mainDashboard section:not(.hidden) table') || document.querySelector('#mainDashboard table');
      if (!visibleTable) {
        this.setStatus('No active data table found to export.', 'warning');
        return;
      }
      let csv = [];
      visibleTable.querySelectorAll('tr').forEach(row => {
        let cols = [];
        row.querySelectorAll('th, td').forEach(c => {
          const safe = window.AzdoSecurity ? window.AzdoSecurity.sanitizeCsvCell(c.innerText) : c.innerText;
          cols.push(`"${safe.replace(/"/g, '""')}"`);
        });
        csv.push(cols.join(','));
      });
      if (csv.length <= 1) {
        this.setStatus('No data available to export.', 'warning');
        return;
      }
      const blob = new Blob(['\uFEFF' + csv.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = defaultFilename;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        document.body.removeChild(a);
        URL.revokeObjectURL(a.href);
      }, 100);
      return;
    }

    // Build complete CSV content with UTF-8 BOM
    const csvLines = [toCsvRow(headers), ...rows.map(r => toCsvRow(r))];
    const blob = new Blob(['\uFEFF' + csvLines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = defaultFilename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(a.href);
    }, 100);

    this.setStatus(`Exported ${rows.length.toLocaleString()} ${entityName} to ${defaultFilename}`, 'success');
  },

  escapeHtml(str) {
    return window.AzdoSecurity ? window.AzdoSecurity.escapeHtml(str) : String(str || '');
  },

  bindProjectPickerEvents() {
    const self = this;
    const picker = document.getElementById('azDashTeamPicker');
    const menu = document.getElementById('azDashProjectMenu');
    const searchInput = document.getElementById('azDashProjectSearch');

    picker?.addEventListener('click', (e) => {
      e.stopPropagation();
      self.toggleDashboardProjectMenu();
    });

    document.getElementById('btnBannerSelectProject')?.addEventListener('click', (e) => {
      e.stopPropagation();
      self.openDashboardProjectMenu();
    });

    searchInput?.addEventListener('click', (e) => e.stopPropagation());
    searchInput?.addEventListener('input', (e) => {
      const q = e.target.value.toLowerCase().trim();
      document.querySelectorAll('#azDashProjectList .az-dash-project-item').forEach(item => {
        const name = (item.dataset.project || '').toLowerCase();
        item.style.display = !q || name.includes(q) ? 'flex' : 'none';
      });
    });

    document.addEventListener('click', (e) => {
      if (!menu?.contains(e.target) && !picker?.contains(e.target)) {
        self.closeDashboardProjectMenu();
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !menu?.classList.contains('hidden')) {
        self.closeDashboardProjectMenu();
      }
    });
  },

  toggleDashboardProjectMenu() {
    const menu = document.getElementById('azDashProjectMenu');
    if (menu?.classList.contains('hidden')) {
      this.openDashboardProjectMenu();
    } else {
      this.closeDashboardProjectMenu();
    }
  },

  openDashboardProjectMenu() {
    const menu = document.getElementById('azDashProjectMenu');
    const picker = document.getElementById('azDashTeamPicker');
    const searchInput = document.getElementById('azDashProjectSearch');

    this.populateDashboardProjectMenu();
    menu?.classList.remove('hidden');
    picker?.classList.add('active');
    picker?.setAttribute('aria-expanded', 'true');
    if (searchInput) {
      searchInput.value = '';
      setTimeout(() => searchInput.focus(), 50);
    }
  },

  closeDashboardProjectMenu() {
    const menu = document.getElementById('azDashProjectMenu');
    const picker = document.getElementById('azDashTeamPicker');
    menu?.classList.add('hidden');
    picker?.classList.remove('active');
    picker?.setAttribute('aria-expanded', 'false');
  },

  populateDashboardProjectMenu() {
    const listEl = document.getElementById('azDashProjectList');
    if (!listEl) return;

    const currentProject = document.getElementById('projectSelect')?.value || '';
    const projects = this.cachedProjects || [];

    if (projects.length === 0) {
      listEl.innerHTML = `<div class="az-dash-project-empty">No authorized projects found for your account.</div>`;
      return;
    }

    const self = this;
    const scopeHeader = this.isOrgAdmin
      ? `<div class="az-dash-project-scope-header admin-scope">👑 Organization Admin (${projects.length} Projects)</div>`
      : `<div class="az-dash-project-scope-header user-scope">👤 Assigned Projects (${projects.length})</div>`;

    const html = scopeHeader + projects.map(p => {
      const isSelected = p.name === currentProject;
      return `
        <div class="az-dash-project-item ${isSelected ? 'selected' : ''}" role="option" tabindex="0" aria-selected="${isSelected ? 'true' : 'false'}" data-project="${self.escapeHtml(p.name)}">
          <svg class="az-dash-project-item-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <rect x="3" y="3" width="7" height="7"></rect>
            <rect x="14" y="3" width="7" height="7"></rect>
            <rect x="14" y="14" width="7" height="7"></rect>
            <rect x="3" y="14" width="7" height="7"></rect>
          </svg>
          <span class="az-dash-project-item-name" title="${self.escapeHtml(p.name)}">${self.escapeHtml(p.name)}</span>
          ${isSelected ? '<span class="az-dash-project-item-check">✓</span>' : ''}
        </div>
      `;
    }).join('');

    listEl.innerHTML = html;

    listEl.querySelectorAll('.az-dash-project-item').forEach(item => {
      const pickProject = () => {
        const projName = item.dataset.project;
        const select = document.getElementById('projectSelect');
        if (select) {
          select.value = projName;
        }
        self.closeDashboardProjectMenu();
        self.handleProjectSelect();
      };
      item.addEventListener('click', pickProject);
      item.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          pickProject();
        }
      });
    });
  }
};

document.addEventListener('DOMContentLoaded', () => window.HubApp.init());