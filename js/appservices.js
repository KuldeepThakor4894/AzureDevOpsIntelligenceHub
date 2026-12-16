// Azure DevOps Intelligence Hub - Project-Wise Azure App Services, Databases & Hit Analytics
(function (global) {
  'use strict';

  function escapeHtml(str) {
    return global.AzdoSecurity ? global.AzdoSecurity.escapeHtml(str) : String(str ?? '');
  }

  function sanitizeUrl(url, fallback = '') {
    return global.AzdoSecurity ? global.AzdoSecurity.sanitizeUrl(url, fallback) : (url || fallback);
  }

  function extractResourceGroup(armId) {
    const m = String(armId || '').match(/\/resourceGroups\/([^/]+)/i);
    return m ? m[1] : '';
  }

  function extractSubscriptionId(armId) {
    const m = String(armId || '').match(/\/subscriptions\/([^/]+)/i);
    return m ? m[1] : '';
  }

  function formatNumberOrUnavailable(val, suffix = '') {
    if (val === null || val === undefined || Number.isNaN(Number(val))) return 'Unavailable';
    return `${Number(val).toLocaleString()}${suffix}`;
  }

  function inferEnvironment({ tags = {}, resourceGroup = '', name = '', devopsEnv = '' } = {}) {
    const t = tags || {};
    const tagEnv = t.Environment || t.environment || t.Env || t.env || t.Stage || t.stage || '';
    const candidate = String(tagEnv || devopsEnv || '').trim();
    const text = `${candidate} ${resourceGroup} ${name}`.toLowerCase();

    if (candidate) {
      const lc = candidate.toLowerCase();
      if (lc.includes('preprod') || lc.includes('pre-prod') || lc.includes('pre prod') || lc.includes('staging') || lc === 'stg') return 'PreProd';
      if (lc === 'uat' || lc.includes('uat')) return 'UAT';
      if (lc === 'qa' || lc.includes('qa') || lc.includes('test')) return 'QA';
      if (lc.includes('prod')) return 'Production';
      if (lc.includes('dev')) return 'Dev';
      return candidate;
    }

    if (/(^|[-_.\s])(preprod|pre-prod|staging|stg)([-_.\s]|$)/i.test(text)) return 'PreProd';
    if (/(^|[-_.\s])uat([-_.\s]|$)/i.test(text)) return 'UAT';
    if (/(^|[-_.\s])(qa|test)([-_.\s]|$)/i.test(text)) return 'QA';
    if (/(^|[-_.\s])(prod|production|prd)([-_.\s]|$)/i.test(text)) return 'Production';
    if (/(^|[-_.\s])(dev|development)([-_.\s]|$)/i.test(text)) return 'Dev';
    return 'Unspecified';
  }

  function classifyAppServiceKind(resource = {}) {
    const armType = String(resource.type || '').toLowerCase();
    const kind = String(resource.kind || '').toLowerCase();
    if (armType.includes('microsoft.sql/') || armType.includes('documentdb') || armType.includes('dbforpostgresql') || armType.includes('dbformysql')) {
      return { resourceType: 'Database', reason: 'ARM Resource Type' };
    }
    if (armType.includes('staticsites') || kind.includes('static')) {
      return { resourceType: 'UI', reason: 'Azure Static Web App' };
    }

    const tags = resource.tags || {};
    const tagRole = String(tags.Role || tags.role || tags.Type || tags.type || tags.Layer || tags.layer || tags.Tier || tags.tier || tags.AppType || '').toLowerCase();
    if (tagRole.includes('ui') || tagRole.includes('frontend') || tagRole.includes('portal') || tagRole.includes('spa') || tagRole.includes('client')) {
      return { resourceType: 'UI', reason: `ARM Tag (${tagRole})` };
    }
    if (tagRole.includes('api') || tagRole.includes('backend') || tagRole.includes('service') || tagRole.includes('function')) {
      return { resourceType: 'API', reason: `ARM Tag (${tagRole})` };
    }

    const nameAndHost = `${resource.name || ''} ${resource.defaultHostName || ''}`.toLowerCase();
    if (/(^|[-_.])(ui|web-ui|webui|frontend|portal|spa|admin-ui|client-app)([-_.]|$)/i.test(nameAndHost) && !/(^|[-_.])api([-_.]|$)/i.test(nameAndHost)) {
      return { resourceType: 'UI', reason: 'Naming/Hostname Convention' };
    }

    return {
      resourceType: 'API',
      reason: kind.includes('functionapp') ? 'Azure Function / API App' : 'ARM Microsoft.Web/sites'
    };
  }

  function getTimeWindow(range = '7d', customFrom = null, customTo = null) {
    const now = new Date();
    let end = now;
    let start = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

    if (range === '24h') {
      start = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    } else if (range === '30d') {
      start = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    } else if (range === 'custom' && customFrom && customTo) {
      const f = new Date(`${customFrom}T00:00:00Z`);
      const t = new Date(`${customTo}T23:59:59Z`);
      if (!isNaN(f.getTime()) && !isNaN(t.getTime()) && t >= f) {
        start = f;
        end = t > now ? now : t;
      }
    }

    const diffHours = Math.max(1, (end.getTime() - start.getTime()) / 3600000);
    const interval = diffHours <= 48 ? 'PT1H' : (diffHours <= 240 ? 'PT6H' : 'P1D');
    return {
      startIso: start.toISOString(),
      endIso: end.toISOString(),
      timespan: `${start.toISOString()}/${end.toISOString()}`,
      interval
    };
  }

  function parseArmMetricValues(metricsJson) {
    const list = metricsJson?.value || [];
    const byName = {};
    list.forEach(m => {
      const key = String(m.name?.value || '').toLowerCase();
      if (key) byName[key] = m;
    });

    const sumMetric = (metricName) => {
      const m = byName[metricName.toLowerCase()];
      if (!m || !Array.isArray(m.timeseries) || m.timeseries.length === 0) return null;
      let total = 0;
      let hasPoint = false;
      m.timeseries.forEach(ts => {
        (ts.data || []).forEach(pt => {
          if (typeof pt.total === 'number' && Number.isFinite(pt.total)) {
            total += pt.total;
            hasPoint = true;
          }
        });
      });
      return hasPoint ? Math.round(total) : null;
    };

    const avgMetricMs = (metricName) => {
      const m = byName[metricName.toLowerCase()];
      if (!m || !Array.isArray(m.timeseries) || m.timeseries.length === 0) return null;
      const unit = String(m.unit || '').toLowerCase();
      const mult = unit === 'seconds' ? 1000 : 1;
      let sum = 0;
      let count = 0;
      m.timeseries.forEach(ts => {
        (ts.data || []).forEach(pt => {
          if (typeof pt.average === 'number' && Number.isFinite(pt.average) && pt.average >= 0) {
            sum += pt.average * mult;
            count++;
          }
        });
      });
      return count > 0 ? Math.round((sum / count) * 10) / 10 : null;
    };

    const avgMetricPercent = (metricName) => {
      const m = byName[metricName.toLowerCase()];
      if (!m || !Array.isArray(m.timeseries) || m.timeseries.length === 0) return null;
      let sum = 0;
      let count = 0;
      m.timeseries.forEach(ts => {
        (ts.data || []).forEach(pt => {
          if (typeof pt.average === 'number' && Number.isFinite(pt.average)) {
            sum += pt.average;
            count++;
          }
        });
      });
      return count > 0 ? Math.round((sum / count) * 10) / 10 : null;
    };

    // Build authentic timestamped trend buckets
    const trendMap = new Map();
    const recordTrend = (metricName, field) => {
      const m = byName[metricName.toLowerCase()];
      if (!m || !Array.isArray(m.timeseries)) return;
      m.timeseries.forEach(ts => {
        (ts.data || []).forEach(pt => {
          if (!pt.timeStamp) return;
          const bucket = trendMap.get(pt.timeStamp) || { ts: pt.timeStamp, total: 0, http4xx: 0, http5xx: 0, hasData: false };
          if (typeof pt.total === 'number' && Number.isFinite(pt.total)) {
            bucket[field] += pt.total;
            bucket.hasData = true;
          }
          trendMap.set(pt.timeStamp, bucket);
        });
      });
    };

    recordTrend('Requests', 'total');
    recordTrend('Http4xx', 'http4xx');
    recordTrend('Http5xx', 'http5xx');

    const totalRequests = sumMetric('Requests');
    const http2xx = sumMetric('Http2xx');
    const http3xx = sumMetric('Http3xx');
    const http4xx = sumMetric('Http4xx');
    const http5xx = sumMetric('Http5xx');

    let failedRequests = null;
    if (http4xx !== null || http5xx !== null) {
      failedRequests = (http4xx || 0) + (http5xx || 0);
    }

    let successfulRequests = null;
    if (http2xx !== null || http3xx !== null) {
      successfulRequests = (http2xx || 0) + (http3xx || 0);
    } else if (totalRequests !== null && failedRequests !== null) {
      successfulRequests = Math.max(0, totalRequests - failedRequests);
    }

    const avgResponseTimeMs = avgMetricMs('AverageResponseTime');
    const connectionSuccess = sumMetric('connection_successful');
    const connectionFailed = sumMetric('connection_failed');
    const totalDbRequests = sumMetric('TotalRequests');
    const avgDtuPct = avgMetricPercent('dtu_consumption_percent');
    const avgCpuPct = avgMetricPercent('cpu_percent');

    const trendPoints = Array.from(trendMap.values())
      .filter(p => p.hasData)
      .sort((a, b) => new Date(a.ts) - new Date(b.ts));

    return {
      totalRequests,
      successfulRequests,
      failedRequests,
      http2xx,
      http3xx,
      http4xx,
      http5xx,
      avgResponseTimeMs,
      connectionSuccess,
      connectionFailed,
      totalDbRequests,
      avgDtuPct,
      avgCpuPct,
      trendPoints
    };
  }

  function extractDevOpsDeploymentTargets(projectName, { endpoints = [], releaseDefs = [], buildDefs = [] }) {
    const subscriptionIds = new Set();
    const explicitResourceGroups = new Set();
    const resources = [];
    const subByEndpointId = new Map();

    (endpoints || []).forEach(ep => {
      const subId = ep.data?.subscriptionId || ep.authorization?.parameters?.subscriptionId || '';
      if (subId) {
        subscriptionIds.add(String(subId));
        subByEndpointId.set(String(ep.id), String(subId));
        if (ep.name) subByEndpointId.set(String(ep.name), String(subId));
      }
      const scope = String(ep.data?.scope || ep.authorization?.parameters?.scope || '');
      const rg = extractResourceGroup(scope);
      if (rg) explicitResourceGroups.add(rg);
    });

    (releaseDefs || []).forEach(def => {
      (def.environments || []).forEach(env => {
        const envName = env.name || '';
        const deployPhases = env.deployPhases || [];
        deployPhases.forEach(phase => {
          (phase.workflowTasks || []).forEach(task => {
            if (task.enabled === false) return;
            const inp = task.inputs || {};
            const taskId = String(task.taskId || '').toLowerCase();
            const taskName = String(task.name || '').toLowerCase();

            const rg = inp.ResourceGroupName || inp.resourceGroupName || inp.ResourceGroup || '';
            if (rg) explicitResourceGroups.add(String(rg).trim());

            const subConn = inp.ConnectedServiceName || inp.ConnectedServiceNameARM || inp.azureSubscription || '';
            const mappedSubId = subByEndpointId.get(String(subConn)) || '';

            const webAppName = inp.WebAppName || inp.appName || inp.webAppName || inp.FunctionAppName || '';
            if (webAppName) {
              const appTypeRaw = String(inp.WebAppKind || inp.appType || '').toLowerCase();
              const cls = classifyAppServiceKind({
                name: webAppName,
                kind: appTypeRaw,
                type: 'Microsoft.Web/sites'
              });
              resources.push({
                project: projectName,
                id: `azdo-rel:${projectName}:${cls.resourceType}:${webAppName}:${rg || envName}`.toLowerCase(),
                name: String(webAppName).trim(),
                resourceType: cls.resourceType,
                classificationReason: `${cls.reason} (Release: ${def.name})`,
                resourceGroup: String(rg || 'Unavailable (DevOps Only)').trim(),
                region: 'Unavailable (ARM Not Connected)',
                environment: inferEnvironment({ resourceGroup: rg, name: webAppName, devopsEnv: envName }),
                hostname: '',
                url: '',
                status: 'Unavailable (ARM Not Connected)',
                subscriptionId: mappedSubId,
                serverName: '',
                source: 'Azure DevOps Release Definition',
                pipelineRef: `${def.name} (${envName})`
              });
            }

            const serverName = inp.ServerName || inp.serverName || '';
            const dbName = inp.DatabaseName || inp.databaseName || '';
            if (dbName || (serverName && (taskName.includes('sql') || taskName.includes('dacpac') || taskId.includes('ce85a08b')))) {
              const cleanDbName = String(dbName || serverName).trim();
              resources.push({
                project: projectName,
                id: `azdo-db:${projectName}:${serverName}:${cleanDbName}:${rg || envName}`.toLowerCase(),
                name: cleanDbName,
                resourceType: 'Database',
                classificationReason: `Release Task (${def.name})`,
                resourceGroup: String(rg || 'Unavailable (DevOps Only)').trim(),
                region: 'Unavailable (ARM Not Connected)',
                environment: inferEnvironment({ resourceGroup: rg, name: cleanDbName, devopsEnv: envName }),
                hostname: serverName ? String(serverName).trim() : '',
                url: '',
                status: 'Unavailable (ARM Not Connected)',
                subscriptionId: mappedSubId,
                serverName: serverName ? String(serverName).trim() : 'Unavailable',
                source: 'Azure DevOps Release Definition',
                pipelineRef: `${def.name} (${envName})`
              });
            }
          });
        });
      });
    });

    (buildDefs || []).forEach(b => {
      const vars = b.variables || {};
      const val = (k) => {
        for (const [vk, vv] of Object.entries(vars)) {
          if (vk.toLowerCase() === k.toLowerCase() && vv && !vv.isSecret && vv.value) return String(vv.value).trim();
        }
        return '';
      };
      const rg = val('resourceGroupName') || val('resourceGroup') || val('rgName');
      if (rg) explicitResourceGroups.add(rg);
      const appName = val('webAppName') || val('appServiceName') || val('apiAppName') || val('uiAppName');
      if (appName) {
        const cls = classifyAppServiceKind({ name: appName, type: 'Microsoft.Web/sites' });
        resources.push({
          project: projectName,
          id: `azdo-bld:${projectName}:${cls.resourceType}:${appName}:${rg}`.toLowerCase(),
          name: appName,
          resourceType: cls.resourceType,
          classificationReason: `${cls.reason} (Pipeline: ${b.name})`,
          resourceGroup: rg || 'Unavailable (DevOps Only)',
          region: 'Unavailable (ARM Not Connected)',
          environment: inferEnvironment({ resourceGroup: rg, name: appName }),
          hostname: '',
          url: '',
          status: 'Unavailable (ARM Not Connected)',
          subscriptionId: '',
          serverName: '',
          source: 'Azure DevOps Pipeline Variable',
          pipelineRef: b.name
        });
      }
      const dbName = val('databaseName') || val('sqlDatabaseName');
      const srvName = val('sqlServerName') || val('serverName');
      if (dbName) {
        resources.push({
          project: projectName,
          id: `azdo-bld-db:${projectName}:${srvName}:${dbName}`.toLowerCase(),
          name: dbName,
          resourceType: 'Database',
          classificationReason: `Pipeline Variable (${b.name})`,
          resourceGroup: rg || 'Unavailable (DevOps Only)',
          region: 'Unavailable (ARM Not Connected)',
          environment: inferEnvironment({ resourceGroup: rg, name: dbName }),
          hostname: srvName || '',
          url: '',
          status: 'Unavailable (ARM Not Connected)',
          subscriptionId: '',
          serverName: srvName || 'Unavailable',
          source: 'Azure DevOps Pipeline Variable',
          pipelineRef: b.name
        });
      }
    });

    return {
      subscriptionIds: Array.from(subscriptionIds),
      explicitResourceGroups: Array.from(explicitResourceGroups),
      resources
    };
  }

  function matchArmResourcesToProject({
    projectName,
    armWebSites = [],
    armDatabases = [],
    devopsDiscovery = { subscriptionIds: [], explicitResourceGroups: [], resources: [] },
    allProjectNames = []
  }) {
    const cleanProj = String(projectName || '').trim();
    const normProj = cleanProj.toLowerCase().replace(/[^a-z0-9]/g, '');
    const explicitRgs = new Set((devopsDiscovery.explicitResourceGroups || []).map(r => r.toLowerCase()));
    const linkedSubs = new Set((devopsDiscovery.subscriptionIds || []).map(s => s.toLowerCase()));
    const devopsByName = new Map();
    (devopsDiscovery.resources || []).forEach(r => {
      const k = `${r.resourceType}:${r.name.toLowerCase()}`;
      if (!devopsByName.has(k)) devopsByName.set(k, r);
    });

    const matchesProject = (armRes) => {
      const rg = extractResourceGroup(armRes.id).toLowerCase();
      const subId = extractSubscriptionId(armRes.id).toLowerCase();
      const tags = armRes.tags || {};
      const tagProj = String(tags.Project || tags.project || tags.Application || tags.application || tags.azdoProject || '').trim().toLowerCase();
      const nameLower = String(armRes.name || '').toLowerCase();

      if (tagProj && (tagProj === cleanProj.toLowerCase() || tagProj.replace(/[^a-z0-9]/g, '') === normProj)) {
        return true;
      }
      if (rg && explicitRgs.has(rg)) {
        return true;
      }
      if (devopsByName.has(`API:${nameLower}`) || devopsByName.has(`UI:${nameLower}`) || devopsByName.has(`Database:${nameLower}`)) {
        return true;
      }
      // Match RG naming aligned cleanly with project slug (e.g. rg-abs-dev -> ABS-Dev)
      const normRg = rg.replace(/[^a-z0-9]/g, '');
      if (normProj.length >= 3 && normRg.includes(normProj)) {
        // Ensure another longer project name isn't a stricter match
        const stricter = (allProjectNames || []).some(other => {
          const on = String(other || '').toLowerCase().replace(/[^a-z0-9]/g, '');
          return on !== normProj && on.length > normProj.length && normRg.includes(on);
        });
        if (!stricter) return true;
      }
      // If subscription is linked exclusively and project has no explicit RG filter yet, allow explicitRG/tag/name match first
      if (linkedSubs.size > 0 && linkedSubs.has(subId) && explicitRgs.size === 0 && !tagProj && allProjectNames.length <= 1) {
        return true;
      }
      return false;
    };

    const mergedByKey = new Map();

    // 1. Add matched ARM Web Sites (API & UI App Services)
    (armWebSites || []).forEach(site => {
      if (!matchesProject(site)) return;
      const rg = extractResourceGroup(site.id);
      const subId = extractSubscriptionId(site.id);
      const host = site.properties?.defaultHostName || (site.properties?.hostNames || [])[0] || '';
      const cls = classifyAppServiceKind({
        type: site.type || 'Microsoft.Web/sites',
        kind: site.kind,
        tags: site.tags,
        name: site.name,
        defaultHostName: host
      });
      const devopsMatch = devopsByName.get(`${cls.resourceType}:${String(site.name || '').toLowerCase()}`);
      const env = inferEnvironment({
        tags: site.tags,
        resourceGroup: rg,
        name: site.name,
        devopsEnv: devopsMatch?.environment !== 'Unspecified' ? devopsMatch?.environment : ''
      });
      const cleanUrl = host ? sanitizeUrl(`https://${host}`, '') : '';
      const armId = String(site.id || '');
      const azurePortalUrl = armId.startsWith('/subscriptions/')
        ? sanitizeUrl(`https://portal.azure.com/#resource${armId}`, '')
        : '';
      const siteProps = site.properties || {};
      const siteCfg = siteProps.siteConfig || {};
      const httpsOnly = typeof siteProps.httpsOnly === 'boolean' ? siteProps.httpsOnly : null;
      const minTlsVersion = siteCfg.minTlsVersion ? String(siteCfg.minTlsVersion) : '';
      const runtimeStack = String(
        siteCfg.linuxFxVersion ||
        siteCfg.windowsFxVersion ||
        (siteCfg.netFrameworkVersion ? `.NET ${siteCfg.netFrameworkVersion}` : '') ||
        (String(site.kind || '').toLowerCase().includes('functionapp') ? 'Azure Functions' : '')
      );

      mergedByKey.set(armId.toLowerCase(), {
        project: cleanProj,
        id: site.id,
        armId: site.id,
        name: site.name,
        resourceType: cls.resourceType,
        classificationReason: cls.reason,
        resourceGroup: rg || '—',
        region: site.location || '—',
        environment: env,
        hostname: host || 'Unavailable',
        url: cleanUrl,
        azurePortalUrl,
        status: siteProps.state || 'Unknown',
        httpsOnly,
        minTlsVersion,
        runtimeStack,
        subscriptionId: subId,
        serverName: '',
        tags: site.tags || {},
        kind: site.kind || 'app',
        source: devopsMatch ? 'Azure ARM + DevOps' : 'Azure Resource Manager',
        pipelineRef: devopsMatch?.pipelineRef || '',
        metrics: null
      });
    });

    // 2. Add matched ARM Databases
    (armDatabases || []).forEach(db => {
      if (!matchesProject(db)) return;
      const rg = extractResourceGroup(db.id);
      const subId = extractSubscriptionId(db.id);
      const armType = String(db.type || '').toLowerCase();
      // Exclude SQL system master DB
      if (armType.includes('microsoft.sql/servers/databases') && String(db.name || '').split('/').pop().toLowerCase() === 'master') {
        return;
      }

      const nameParts = String(db.name || '').split('/');
      const dbShortName = nameParts.length > 1 ? nameParts[nameParts.length - 1] : db.name;
      const serverFromId = (String(db.id || '').match(/\/servers\/([^/]+)/i) || [])[1] || '';
      const serverName = db.serverName || db.properties?.serverName || serverFromId || db.properties?.fullyQualifiedDomainName || dbShortName;
      const devopsMatch = devopsByName.get(`Database:${String(dbShortName || '').toLowerCase()}`);
      const env = inferEnvironment({
        tags: db.tags,
        resourceGroup: rg,
        name: dbShortName,
        devopsEnv: devopsMatch?.environment !== 'Unspecified' ? devopsMatch?.environment : ''
      });
      const dbStatus = db.properties?.status || db.properties?.state || db.status || 'Available';
      const dbArmId = String(db.id || '');
      const dbPortalUrl = dbArmId.startsWith('/subscriptions/')
        ? sanitizeUrl(`https://portal.azure.com/#resource${dbArmId}`, '')
        : '';

      mergedByKey.set(dbArmId.toLowerCase(), {
        project: cleanProj,
        id: db.id,
        armId: db.id,
        name: dbShortName,
        resourceType: 'Database',
        classificationReason: db.type || 'Azure Database',
        resourceGroup: rg || '—',
        region: db.location || '—',
        environment: env,
        hostname: db.properties?.fullyQualifiedDomainName || db.properties?.documentEndpoint || serverName || '',
        url: '',
        azurePortalUrl: dbPortalUrl,
        status: dbStatus,
        subscriptionId: subId,
        serverName: serverName || '—',
        tags: db.tags || {},
        kind: db.kind || db.type || 'database',
        source: devopsMatch ? 'Azure ARM + DevOps' : 'Azure Resource Manager',
        pipelineRef: devopsMatch?.pipelineRef || '',
        metrics: null
      });
    });

    // 3. Include any Azure DevOps discovered resources not yet found in ARM (when ARM isn't connected or cross-sub)
    const existingNames = new Set(Array.from(mergedByKey.values()).map(v => `${v.resourceType}:${v.name.toLowerCase()}`));
    (devopsDiscovery.resources || []).forEach(r => {
      const k = `${r.resourceType}:${r.name.toLowerCase()}`;
      if (existingNames.has(k)) return;
      existingNames.add(k);
      mergedByKey.set(r.id, { ...r, metrics: null });
    });

    return Array.from(mergedByKey.values()).sort((a, b) => a.resourceType.localeCompare(b.resourceType) || a.name.localeCompare(b.name));
  }

  const AppServicesModule = {
    projectsData: [],
    allResources: [],
    expandedProjects: new Set(),
    userSelectedAll: false,
    fetchedScopeKey: '',
    filters: {
      project: 'all',
      environment: 'all',
      resourceType: 'all',
      search: '',
      timeRange: '7d',
      dateFrom: null,
      dateTo: null
    },
    trendChart: null,
    breakdownChart: null,
    eventsBound: false,
    lastFetchedAt: null,
    hasArmConnection: false,
    armAuthExpired: false,
    armThrottleCount: 0,
    lastArmError: '',

    escapeHtml,
    sanitizeUrl,
    extractResourceGroup,
    inferEnvironment,
    classifyAppServiceKind,
    getTimeWindow,
    parseArmMetricValues,
    extractDevOpsDeploymentTargets,
    matchArmResourcesToProject,

    initEvents() {
      if (this.eventsBound) return;
      if (!document.getElementById('btnRefreshAppServices') && !document.getElementById('btnAppSvcArmConnect')) return;
      this.eventsBound = true;

      document.getElementById('btnAppSvcArmConnect')?.addEventListener('click', () => this.connectArmSession());
      document.getElementById('btnAppSvcArmClear')?.addEventListener('click', () => this.clearArmSession());

      document.getElementById('appSvcProjectFilter')?.addEventListener('change', (e) => {
        const val = e.target.value || 'all';
        this.userSelectedAll = (val === 'all');
        this.filters.project = val;
        if (val !== 'all') this.expandedProjects.add(val);

        if (val === 'all') {
          if (this.fetchedScopeKey !== 'all' && global.HubApp?.cachedProjects?.length > 1) {
            global.HubApp.execAppServicesFetch?.();
            return;
          }
        } else if (this.fetchedScopeKey !== 'all' && this.fetchedScopeKey !== val) {
          global.HubApp?.execAppServicesFetch?.();
          return;
        }
        this.applyFiltersAndRender();
      });
      document.getElementById('appSvcEnvFilter')?.addEventListener('change', (e) => {
        this.filters.environment = e.target.value || 'all';
        this.applyFiltersAndRender();
      });
      document.getElementById('appSvcTypeFilter')?.addEventListener('change', (e) => {
        this.filters.resourceType = e.target.value || 'all';
        this.applyFiltersAndRender();
      });
      document.getElementById('appSvcSearchInput')?.addEventListener('input', (e) => {
        this.filters.search = (e.target.value || '').trim().toLowerCase();
        this.applyFiltersAndRender();
      });
      document.getElementById('appSvcTimeRangeSelect')?.addEventListener('change', (e) => {
        this.filters.timeRange = e.target.value || '7d';
        document.getElementById('appSvcCustomRangeGroup')?.classList.toggle('hidden', this.filters.timeRange !== 'custom');
      });
      document.getElementById('btnAppSvcExpandAll')?.addEventListener('click', () => {
        this.projectsData.forEach(p => this.expandedProjects.add(p.project));
        this.applyFiltersAndRender();
      });
      document.getElementById('btnAppSvcCollapseAll')?.addEventListener('click', () => {
        this.expandedProjects.clear();
        this.applyFiltersAndRender();
      });
      document.getElementById('btnRefreshAppServices')?.addEventListener('click', () => {
        if (window.HubApp && typeof window.HubApp.execAppServicesFetch === 'function') {
          window.HubApp.execAppServicesFetch();
        }
      });
      document.getElementById('btnExportAppSvcXlsx')?.addEventListener('click', () => this.exportXlsx());
      document.getElementById('btnExportAppSvcCsv')?.addEventListener('click', () => this.exportCsv());
    },

    updateArmAuthStatusBanner() {
      const armAuth = global.AzdoSecurity?.AzureMonitorAuth;
      this.hasArmConnection = !!(armAuth && armAuth.isArmAuthenticated());
      const badge = document.getElementById('appSvcArmStatusBadge');
      const clearBtn = document.getElementById('btnAppSvcArmClear');
      if (badge) {
        if (this.armAuthExpired && this.hasArmConnection) {
          badge.className = 'badge badge-failed';
          badge.textContent = 'ARM Token Expired (401) — Reconnect';
        } else if (this.hasArmConnection) {
          badge.className = 'badge badge-succeeded';
          badge.textContent = 'Azure ARM + Monitor Connected';
        } else {
          badge.className = 'badge badge-warning';
          badge.textContent = 'Azure DevOps Only (ARM Not Connected)';
        }
      }
      if (clearBtn) clearBtn.classList.toggle('hidden', !this.hasArmConnection);
    },

    connectArmSession() {
      const armInput = document.getElementById('appSvcArmTokenInput');
      const aiAppIdInput = document.getElementById('appSvcAiAppIdInput');
      const aiKeyInput = document.getElementById('appSvcAiKeyInput');
      const armToken = (armInput?.value || '').trim();
      const aiAppId = (aiAppIdInput?.value || '').trim();
      const aiKey = (aiKeyInput?.value || '').trim();

      if (!armToken && !(aiAppId && aiKey)) {
        global.HubApp?.showModal('Enter an Azure Resource Manager (ARM) Bearer token (management.azure.com) or Application Insights App ID & API Key.');
        return;
      }

      if (armToken && global.AzdoSecurity?.AzureMonitorAuth) {
        global.AzdoSecurity.AzureMonitorAuth.setArmToken(armToken);
        this.armAuthExpired = false;
        this.lastArmError = '';
        if (armInput) armInput.value = '';
      }
      if (aiAppId && aiKey && global.AzdoSecurity?.AzureMonitorAuth) {
        global.AzdoSecurity.AzureMonitorAuth.setAppInsightsCredentials({ appId: aiAppId, apiKey: aiKey });
        if (aiKeyInput) aiKeyInput.value = '';
      }

      this.updateArmAuthStatusBanner();
      global.HubApp?.setStatus('Azure Monitor / ARM session token stored in volatile memory (never saved to localStorage).', 'success');
      if (global.HubApp?.cachedProjects?.length) {
        global.HubApp.execAppServicesFetch();
      }
    },

    clearArmSession() {
      global.AzdoSecurity?.AzureMonitorAuth?.clear();
      this.armAuthExpired = false;
      this.lastArmError = '';
      this.updateArmAuthStatusBanner();
      global.HubApp?.setStatus('Azure ARM / Monitor credentials cleared from memory.', 'info');
      if (global.HubApp?.cachedProjects?.length) {
        global.HubApp.execAppServicesFetch();
      }
    },

    async fetchArmJson(url, armHeader) {
      if (!armHeader) return null;
      const maxAttempts = 2;
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        let res;
        try {
          res = await fetch(url, {
            headers: { 'Authorization': armHeader, 'Accept': 'application/json' }
          });
        } catch (netErr) {
          if (attempt === 0) {
            await new Promise(r => setTimeout(r, 150));
            continue;
          }
          this.lastArmError = netErr?.message || 'Azure ARM network error.';
          return null;
        }

        if (res.ok) {
          return res.json();
        }

        if (res.status === 401) {
          this.armAuthExpired = true;
          this.lastArmError = 'Azure ARM Bearer token expired or unauthorized (HTTP 401). Please paste a fresh ARM token and click Connect Azure Monitor.';
          this.updateArmAuthStatusBanner();
          return null;
        }

        if (res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504) {
          if (res.status === 429) this.armThrottleCount++;
          if (attempt === 0) {
            const retryAfter = Number(res.headers?.get?.('Retry-After'));
            const waitMs = Number.isFinite(retryAfter) && retryAfter > 0
              ? Math.min(retryAfter * 1000, 2000)
              : 250;
            await new Promise(r => setTimeout(r, waitMs));
            continue;
          }
          this.lastArmError = `Azure ARM endpoint returned HTTP ${res.status}.`;
          return null;
        }

        if (res.status === 403) {
          this.lastArmError = 'Azure ARM access denied (HTTP 403) on one or more subscription resources.';
        }
        return null;
      }
      return null;
    },

    async fetchArmPaginated(startUrl, armHeader, maxPages = 15) {
      const items = [];
      let nextUrl = startUrl;
      let page = 0;
      while (nextUrl && page < maxPages) {
        const data = await this.fetchArmJson(nextUrl, armHeader);
        if (!data) break;
        if (Array.isArray(data.value)) items.push(...data.value);
        nextUrl = data.nextLink || '';
        page++;
      }
      return items;
    },

    async fetch(org, activeProject, scopeProjects = null, opts = {}) {
      const cleanOrg = global.AzdoSecurity ? global.AzdoSecurity.sanitizeOrgSlug(org) : org;
      const adoAuth = global.AzdoSecurity?.getAuthHeader?.() || '';
      if (!cleanOrg || !adoAuth) throw new Error('Authentication session is missing or expired.');

      this.armAuthExpired = false;
      this.armThrottleCount = 0;
      this.lastArmError = '';
      this.initEvents();
      this.updateArmAuthStatusBanner();

      const overlay = document.getElementById('appSvcLoadingOverlay');
      overlay?.classList.remove('hidden');

      try {
        const range = document.getElementById('appSvcTimeRangeSelect')?.value || this.filters.timeRange || '7d';
        const customFrom = range === 'custom' ? (document.getElementById('appSvcDateFrom')?.value || null) : null;
        const customTo = range === 'custom' ? (document.getElementById('appSvcDateTo')?.value || null) : null;
        this.filters.timeRange = range;
        this.filters.dateFrom = customFrom;
        this.filters.dateTo = customTo;
        const timeWin = getTimeWindow(range, customFrom, customTo);

        const authorizedList = Array.isArray(scopeProjects) && scopeProjects.length
          ? scopeProjects.map(p => (typeof p === 'string' ? p : p.name)).filter(Boolean)
          : (global.HubApp?.cachedProjects?.length
            ? global.HubApp.cachedProjects.map(p => p.name).filter(Boolean)
            : (activeProject ? [activeProject] : []));

        const allDropdownProjects = Array.isArray(opts.allProjectsList) && opts.allProjectsList.length
          ? opts.allProjectsList.map(p => (typeof p === 'string' ? p : p.name)).filter(Boolean)
          : (global.HubApp?.cachedProjects?.length
            ? global.HubApp.cachedProjects.map(p => p.name).filter(Boolean)
            : authorizedList);

        const nextScopeKey = (authorizedList.length > 1 || this.userSelectedAll || !activeProject)
          ? 'all'
          : (authorizedList[0] || activeProject);

        if (!authorizedList.length) {
          this.fetchedScopeKey = '';
          this.projectsData = [];
          this.allResources = [];
          this.applyFiltersAndRender();
          return;
        }

        const safeAdoGet = async (url) => {
          try {
            return await global.HubApp.fetchAdoAbsolute(url, adoAuth, { maxRetries: 2 });
          } catch (_) {
            return null;
          }
        };

        // 1. Discover Azure DevOps deployment targets & linked subscriptions per project
        const devopsByProject = {};
        const discoveredSubIds = new Set();
        const encOrg = encodeURIComponent(cleanOrg);

        const perProjTasks = authorizedList.map(projName => async () => {
          const encProj = encodeURIComponent(projName);
          const [epRes, relDefRes, buildDefRes] = await Promise.all([
            safeAdoGet(`https://dev.azure.com/${encOrg}/${encProj}/_apis/serviceendpoint/endpoints?includeDetails=true&api-version=7.1-preview.4`),
            safeAdoGet(`https://vsrm.dev.azure.com/${encOrg}/${encProj}/_apis/release/definitions?$expand=environments&api-version=7.1-preview.4`),
            safeAdoGet(`https://dev.azure.com/${encOrg}/${encProj}/_apis/build/definitions?includeAllProperties=true&api-version=7.1`)
          ]);
          const discovery = extractDevOpsDeploymentTargets(projName, {
            endpoints: epRes?.value || [],
            releaseDefs: relDefRes?.value || [],
            buildDefs: buildDefRes?.value || []
          });
          discovery.subscriptionIds.forEach(s => discoveredSubIds.add(s));
          devopsByProject[projName] = discovery;
        });

        if (global.AzdoEnterpriseClient?.runBounded) {
          await global.AzdoEnterpriseClient.runBounded(perProjTasks, 5);
        } else {
          await Promise.all(perProjTasks.map(t => t()));
        }

        // 2. If ARM token is connected, fetch all Web Sites & Databases across discovered/accessible Subscriptions
        const armAuth = global.AzdoSecurity?.AzureMonitorAuth;
        const armHeader = armAuth?.getArmAuthHeader?.() || '';
        const armWebSites = [];
        const armDatabases = [];

        if (armHeader) {
          const subData = await this.fetchArmJson('https://management.azure.com/subscriptions?api-version=2022-12-01', armHeader);
          const armSubs = (subData?.value || []).map(s => s.subscriptionId).filter(Boolean);
          const allSubs = Array.from(new Set([...discoveredSubIds, ...armSubs])).slice(0, 12);

          await Promise.all(allSubs.map(async (subId) => {
            const encSub = encodeURIComponent(subId);
            const [sites, sqlServers, cosmosAccounts, pgFlex, pgSingle, mysqlFlex, mysqlSingle] = await Promise.all([
              this.fetchArmPaginated(`https://management.azure.com/subscriptions/${encSub}/providers/Microsoft.Web/sites?api-version=2023-12-01`, armHeader, 15),
              this.fetchArmPaginated(`https://management.azure.com/subscriptions/${encSub}/providers/Microsoft.Sql/servers?api-version=2023-05-01-preview`, armHeader, 10),
              this.fetchArmPaginated(`https://management.azure.com/subscriptions/${encSub}/providers/Microsoft.DocumentDB/databaseAccounts?api-version=2024-05-15`, armHeader, 10),
              this.fetchArmPaginated(`https://management.azure.com/subscriptions/${encSub}/providers/Microsoft.DBforPostgreSQL/flexibleServers?api-version=2023-06-01-preview`, armHeader, 10),
              this.fetchArmPaginated(`https://management.azure.com/subscriptions/${encSub}/providers/Microsoft.DBforPostgreSQL/servers?api-version=2017-12-01`, armHeader, 10),
              this.fetchArmPaginated(`https://management.azure.com/subscriptions/${encSub}/providers/Microsoft.DBforMySQL/flexibleServers?api-version=2023-12-30`, armHeader, 10),
              this.fetchArmPaginated(`https://management.azure.com/subscriptions/${encSub}/providers/Microsoft.DBforMySQL/servers?api-version=2017-12-01`, armHeader, 10)
            ]);
            armWebSites.push(...sites);

            const subDbList = [...cosmosAccounts, ...pgFlex, ...pgSingle, ...mysqlFlex, ...mysqlSingle];
            if (sqlServers.length) {
              const sqlSrvTasks = sqlServers.slice(0, 60).map(srv => async () => {
                const srvDbs = await this.fetchArmPaginated(`https://management.azure.com${srv.id}/databases?api-version=2023-05-01-preview`, armHeader, 10);
                srvDbs.forEach(db => {
                  if (!db.serverName && srv.name) db.serverName = srv.name;
                  subDbList.push(db);
                });
              });
              if (global.AzdoEnterpriseClient?.runBounded) {
                await global.AzdoEnterpriseClient.runBounded(sqlSrvTasks, 6);
              } else {
                await Promise.all(sqlSrvTasks.map(t => t()));
              }
            } else if (subDbList.length === 0) {
              // Single-predicate $filter fallback (compatible with ARM /resources and test mocks)
              const fallbackDbs = await this.fetchArmPaginated(
                `https://management.azure.com/subscriptions/${encSub}/resources?$filter=${encodeURIComponent("resourceType eq 'Microsoft.Sql/servers/databases'")}&api-version=2021-04-01`,
                armHeader,
                15
              );
              subDbList.push(...fallbackDbs);
            }

            const seenDbIds = new Set(armDatabases.map(d => String(d.id || '').toLowerCase()).filter(Boolean));
            subDbList.forEach(db => {
              const idKey = String(db.id || '').toLowerCase();
              if (idKey && seenDbIds.has(idKey)) return;
              if (idKey) seenDbIds.add(idKey);
              armDatabases.push(db);
            });
          }));

          // Hydrate SQL Database runtime status where accessible and not already present
          const sqlDbs = armDatabases.filter(d =>
            String(d.type || '').toLowerCase() === 'microsoft.sql/servers/databases' &&
            !String(d.name || '').toLowerCase().endsWith('/master') &&
            String(d.name || '').toLowerCase() !== 'master' &&
            !d.properties?.status
          );
          const sqlDetailTasks = sqlDbs.slice(0, 60).map(db => async () => {
            const detail = await this.fetchArmJson(`https://management.azure.com${db.id}?api-version=2023-05-01-preview`, armHeader);
            if (detail?.properties) {
              db.properties = detail.properties;
            }
          });
          if (global.AzdoEnterpriseClient?.runBounded) {
            await global.AzdoEnterpriseClient.runBounded(sqlDetailTasks, 6);
          } else {
            await Promise.all(sqlDetailTasks.map(t => t()));
          }
        }

        // 3. Correlate ARM & DevOps resources per Project
        const allMatchedResources = [];
        authorizedList.forEach(projName => {
          const projResources = matchArmResourcesToProject({
            projectName: projName,
            armWebSites,
            armDatabases,
            devopsDiscovery: devopsByProject[projName],
            allProjectNames: allDropdownProjects
          });
          allMatchedResources.push(...projResources);
        });

        // 4. Query Azure Monitor Metrics for every ARM resource (bounded concurrency)
        if (armHeader) {
          const metricTasks = allMatchedResources
            .filter(r => r.armId && String(r.armId).startsWith('/subscriptions/'))
            .map(r => async () => {
              const metricNames = r.resourceType === 'Database'
                ? (String(r.kind || '').toLowerCase().includes('documentdb')
                  ? 'TotalRequests,TotalRequestUnits'
                  : (String(r.classificationReason || '').toLowerCase().includes('sql')
                    ? 'connection_successful,connection_failed,dtu_consumption_percent,cpu_percent'
                    : 'active_connections,cpu_percent'))
                : 'Requests,Http2xx,Http3xx,Http4xx,Http5xx,AverageResponseTime';
              const agg = r.resourceType === 'Database' ? 'Total,Average' : 'Total,Average';
              const mUrl = `https://management.azure.com${r.armId}/providers/microsoft.insights/metrics?api-version=2023-10-01&metricnames=${encodeURIComponent(metricNames)}&timespan=${encodeURIComponent(timeWin.timespan)}&interval=${encodeURIComponent(timeWin.interval)}&aggregation=${encodeURIComponent(agg)}`;
              const mJson = await this.fetchArmJson(mUrl, armHeader);
              r.metrics = mJson ? parseArmMetricValues(mJson) : null;
            });

          if (global.AzdoEnterpriseClient?.runBounded) {
            await global.AzdoEnterpriseClient.runBounded(metricTasks, 6);
          } else {
            await Promise.all(metricTasks.map(t => t()));
          }
        }

        // Optional Application Insights aggregate verification when configured
        const aiCreds = armAuth?.getAppInsightsCredentials?.();
        if (aiCreds?.configured) {
          try {
            const headers = aiCreds.getHeaders();
            const kql = `requests | where timestamp between (datetime(${timeWin.startIso}) .. datetime(${timeWin.endIso})) | summarize total=count(), failed=countif(success == false), http4xx=countif(toint(resultCode) >= 400 and toint(resultCode) < 500), http5xx=countif(toint(resultCode) >= 500), avgDurationMs=avg(duration) by cloud_RoleName`;
            const aiRes = await fetch(`https://api.applicationinsights.io/v1/apps/${encodeURIComponent(aiCreds.appId)}/query?query=${encodeURIComponent(kql)}`, { headers });
            if (aiRes.ok) {
              const aiJson = await aiRes.json();
              const tbl = (aiJson.tables || [])[0];
              if (tbl?.rows?.length) {
                const cols = (tbl.columns || []).map(c => c.name);
                const roleIdx = cols.indexOf('cloud_RoleName');
                const totIdx = cols.indexOf('total');
                const failIdx = cols.indexOf('failed');
                const h4Idx = cols.indexOf('http4xx');
                const h5Idx = cols.indexOf('http5xx');
                const durIdx = cols.indexOf('avgDurationMs');
                tbl.rows.forEach(row => {
                  const roleName = String(row[roleIdx] || '').toLowerCase();
                  allMatchedResources.forEach(resItem => {
                    if (resItem.resourceType !== 'Database' && resItem.name.toLowerCase() === roleName && !resItem.metrics) {
                      const tot = Number(row[totIdx]) || 0;
                      const fail = Number(row[failIdx]) || 0;
                      resItem.metrics = {
                        totalRequests: tot,
                        successfulRequests: Math.max(0, tot - fail),
                        failedRequests: fail,
                        http4xx: Number(row[h4Idx]) || 0,
                        http5xx: Number(row[h5Idx]) || 0,
                        avgResponseTimeMs: Math.round((Number(row[durIdx]) || 0) * 10) / 10,
                        trendPoints: []
                      };
                    }
                  });
                });
              }
            }
          } catch (_) { }
        }

        this.allResources = allMatchedResources;
        this.lastFetchedAt = new Date();
        this.populateProjectFilterOptions(allDropdownProjects);

        if (opts.syncSelectedProject !== false && !this.userSelectedAll && activeProject && allDropdownProjects.includes(activeProject)) {
          this.filters.project = activeProject;
          const projSel = document.getElementById('appSvcProjectFilter');
          if (projSel) projSel.value = activeProject;
          this.expandedProjects.clear();
          this.expandedProjects.add(activeProject);
        } else if (activeProject && this.expandedProjects.size === 0) {
          this.expandedProjects.add(activeProject);
        } else if (this.expandedProjects.size === 0 && authorizedList[0]) {
          this.expandedProjects.add(authorizedList[0]);
        }

        this.fetchedScopeKey = nextScopeKey;
        this.applyFiltersAndRender();
        if (this.armAuthExpired && this.lastArmError) {
          global.HubApp?.setStatus?.(this.lastArmError, 'warning');
        }
      } finally {
        overlay?.classList.add('hidden');
      }
    },

    populateProjectFilterOptions(projects) {
      const sel = document.getElementById('appSvcProjectFilter');
      if (!sel) return;
      const cur = sel.value || 'all';
      sel.innerHTML = '<option value="all">All Authorized Projects</option>' +
        (projects || []).map(p => `<option value="${escapeHtml(p)}">${escapeHtml(p)}</option>`).join('');
      if (projects.includes(cur) || cur === 'all') sel.value = cur;
    },

    applyFiltersAndRender() {
      const { project, environment, resourceType, search } = this.filters;
      const filtered = (this.allResources || []).filter(r => {
        if (project !== 'all' && r.project !== project) return false;
        if (environment !== 'all' && String(r.environment || '').toLowerCase() !== environment.toLowerCase()) return false;
        if (resourceType !== 'all' && r.resourceType.toLowerCase() !== resourceType.toLowerCase()) return false;
        if (search) {
          const hay = `${r.project} ${r.name} ${r.resourceGroup} ${r.serverName} ${r.region} ${r.environment} ${r.hostname} ${r.status}`.toLowerCase();
          if (!hay.includes(search)) return false;
        }
        return true;
      });

      // Group filtered resources by project
      const projectMap = new Map();
      filtered.forEach(r => {
        if (!projectMap.has(r.project)) {
          projectMap.set(r.project, {
            project: r.project,
            apiApps: [],
            uiApps: [],
            databases: [],
            totalHits: null,
            hasHitsMetric: false
          });
        }
        const grp = projectMap.get(r.project);
        if (r.resourceType === 'API') grp.apiApps.push(r);
        else if (r.resourceType === 'UI') grp.uiApps.push(r);
        else grp.databases.push(r);

        const reqs = r.metrics?.totalRequests ?? r.metrics?.totalDbRequests ?? r.metrics?.connectionSuccess;
        if (typeof reqs === 'number' && Number.isFinite(reqs)) {
          grp.totalHits = (grp.totalHits || 0) + reqs;
          grp.hasHitsMetric = true;
        }
      });

      this.projectsData = Array.from(projectMap.values()).sort((a, b) => a.project.localeCompare(b.project));
      this.renderSummaryCards(filtered);
      this.renderCharts(filtered, this.projectsData);
      this.renderProjectAccordions(this.projectsData);
    },

    renderSummaryCards(resources) {
      const apis = resources.filter(r => r.resourceType === 'API');
      const uis = resources.filter(r => r.resourceType === 'UI');
      const dbs = resources.filter(r => r.resourceType === 'Database');

      let totalHits = 0;
      let totalSucc = 0;
      let totalFail = 0;
      let total4xx = 0;
      let total5xx = 0;
      let latencySum = 0;
      let latencyCount = 0;
      let hasHits = false;
      let hasSuccFail = false;

      resources.forEach(r => {
        const m = r.metrics;
        if (!m) return;
        const h = m.totalRequests ?? m.totalDbRequests ?? m.connectionSuccess;
        if (typeof h === 'number') {
          totalHits += h;
          hasHits = true;
        }
        if (typeof m.successfulRequests === 'number') {
          totalSucc += m.successfulRequests;
          hasSuccFail = true;
        }
        if (typeof m.failedRequests === 'number') {
          totalFail += m.failedRequests;
          hasSuccFail = true;
        }
        if (typeof m.http4xx === 'number') total4xx += m.http4xx;
        if (typeof m.http5xx === 'number') total5xx += m.http5xx;
        if (typeof m.avgResponseTimeMs === 'number') {
          latencySum += m.avgResponseTimeMs;
          latencyCount++;
        }
      });

      const setTxt = (id, v) => {
        const el = document.getElementById(id);
        if (el) el.textContent = v;
      };
      setTxt('appSvcValApis', apis.length.toLocaleString());
      setTxt('appSvcValUis', uis.length.toLocaleString());
      setTxt('appSvcValDbs', dbs.length.toLocaleString());
      setTxt('appSvcValTotal', resources.length.toLocaleString());
      setTxt('appSvcValHits', hasHits ? totalHits.toLocaleString() : 'Unavailable');

      const subHits = document.getElementById('appSvcSubHits');
      if (subHits) {
        if (hasSuccFail) {
          const avgLat = latencyCount > 0 ? `${Math.round(latencySum / latencyCount)}ms avg` : 'latency N/A';
          subHits.textContent = `2xx/3xx: ${totalSucc.toLocaleString()} · 4xx: ${total4xx.toLocaleString()} · 5xx: ${total5xx.toLocaleString()} · ${avgLat}`;
        } else {
          subHits.textContent = this.hasArmConnection
            ? 'No Azure Monitor datapoints in range'
            : 'Connect ARM / App Insights token for hit metrics';
        }
      }

      const freshEl = document.getElementById('appSvcLastUpdatedText');
      if (freshEl && this.lastFetchedAt) {
        freshEl.textContent = `Updated: ${this.lastFetchedAt.toLocaleTimeString()}`;
      }
    },

    renderCharts(resources, projectsList) {
      const trendCanvas = document.getElementById('appSvcTrendCanvas');
      const trendNotice = document.getElementById('appSvcTrendNotice');
      const brkCanvas = document.getElementById('appSvcBreakdownCanvas');

      const isDark = document.body.classList.contains('theme-dark') || global.HubApp?.currentTheme === 'dark';
      const textColor = isDark ? '#94a3b8' : '#64748b';
      const gridColor = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';

      if (this.trendChart) {
        this.trendChart.destroy();
        this.trendChart = null;
      }

      const bucketMap = new Map();
      resources.forEach(r => {
        (r.metrics?.trendPoints || []).forEach(pt => {
          const cur = bucketMap.get(pt.ts) || { ts: pt.ts, total: 0, failed: 0 };
          cur.total += Number(pt.total) || 0;
          cur.failed += (Number(pt.http4xx) || 0) + (Number(pt.http5xx) || 0);
          bucketMap.set(pt.ts, cur);
        });
      });

      const sortedTrend = Array.from(bucketMap.values()).sort((a, b) => new Date(a.ts) - new Date(b.ts));
      if (sortedTrend.length === 0) {
        if (trendNotice) {
          trendNotice.innerHTML = this.hasArmConnection
            ? '<strong>Unavailable Trend Data</strong><span style="font-size:11.5px; color:var(--text-muted); margin-top:4px;">Azure Monitor returned no request timeseries points for the selected window.</span>'
            : '<strong>Azure Monitor Not Connected</strong><span style="font-size:11.5px; color:var(--text-muted); margin-top:4px;">Provide a session-only ARM / Application Insights token above to load live request trends.</span>';
          trendNotice.classList.remove('hidden');
        }
      } else if (trendCanvas) {
        trendNotice?.classList.add('hidden');
        this.trendChart = new Chart(trendCanvas.getContext('2d'), {
          type: 'line',
          data: {
            labels: sortedTrend.map(p => new Date(p.ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: '2-digit' })),
            datasets: [
              { label: 'Total Hits', data: sortedTrend.map(p => p.total), borderColor: '#0078d4', backgroundColor: 'rgba(0,120,212,0.12)', fill: true },
              { label: 'Failed (4xx/5xx)', data: sortedTrend.map(p => p.failed), borderColor: '#d13438', backgroundColor: 'rgba(209,52,56,0.1)', fill: false }
            ]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { labels: { color: textColor, font: { size: 11 } } } },
            scales: {
              x: { grid: { display: false }, ticks: { color: textColor, font: { size: 10 } } },
              y: { beginAtZero: true, grid: { color: gridColor }, ticks: { color: textColor, font: { size: 10 }, precision: 0 } }
            }
          }
        });
      }

      if (this.breakdownChart) {
        this.breakdownChart.destroy();
        this.breakdownChart = null;
      }
      if (brkCanvas && projectsList.length) {
        this.breakdownChart = new Chart(brkCanvas.getContext('2d'), {
          type: 'bar',
          data: {
            labels: projectsList.map(p => p.project),
            datasets: [
              { label: 'API Apps', data: projectsList.map(p => p.apiApps.length), backgroundColor: '#0078d4' },
              { label: 'UI Apps', data: projectsList.map(p => p.uiApps.length), backgroundColor: '#7c3aed' },
              { label: 'Databases', data: projectsList.map(p => p.databases.length), backgroundColor: '#107c10' }
            ]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { labels: { color: textColor, font: { size: 11 } } } },
            scales: {
              x: { grid: { display: false }, ticks: { color: textColor, font: { size: 10 } } },
              y: { beginAtZero: true, grid: { color: gridColor }, ticks: { color: textColor, font: { size: 10 }, precision: 0 } }
            }
          }
        });
      }
    },

    renderProjectAccordions(projectsList) {
      const container = document.getElementById('appSvcProjectsContainer');
      if (!container) return;

      if (!projectsList.length) {
        container.innerHTML = `
          <div class="mod-table-card" style="padding:36px; text-align:center; color:var(--text-muted);">
            No matching Azure App Services or Databases discovered for the current project &amp; filter selection.
            Connect an Azure ARM / Monitor Bearer token above for full Azure resource inventory and hit telemetry.
          </div>
        `;
        return;
      }

      container.innerHTML = projectsList.map((proj, pIdx) => {
        const isOpen = this.expandedProjects.has(proj.project);
        const totalRes = proj.apiApps.length + proj.uiApps.length + proj.databases.length;
        const hitsLabel = proj.hasHitsMetric ? `${proj.totalHits.toLocaleString()} Hits` : 'Hits: Unavailable';

        const renderAppTable = (rows, label) => {
          if (!rows.length) {
            return `<div style="padding:12px 16px; font-size:12px; color:var(--text-muted);">No ${escapeHtml(label)} matching current filters.</div>`;
          }
          return `
            <div class="portal-table-wrapper">
              <table class="portal-table">
                <thead>
                  <tr>
                    <th>APP SERVICE NAME</th>
                    <th>RESOURCE GROUP</th>
                    <th>AZURE REGION</th>
                    <th>ENVIRONMENT</th>
                    <th>HOSTNAME / URL</th>
                    <th>STATUS</th>
                    <th>TOTAL HITS</th>
                    <th>2XX / 4XX / 5XX</th>
                    <th>AVG LATENCY</th>
                  </tr>
                </thead>
                <tbody>
                  ${rows.map(r => {
                    const m = r.metrics || {};
                    const st = String(r.status || '');
                    const stClass = st.toLowerCase() === 'running' ? 'badge-succeeded' : (st.toLowerCase() === 'stopped' ? 'badge-failed' : 'badge-canceled');
                    const urlHtml = r.url
                      ? `<a href="${escapeHtml(r.url)}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation();">${escapeHtml(r.hostname)}</a>`
                      : `<span style="color:var(--text-muted);">${escapeHtml(r.hostname || 'Unavailable')}</span>`;
                    const codeSplit = (m.successfulRequests !== null && m.successfulRequests !== undefined) || m.http4xx !== null || m.http5xx !== null
                      ? `${formatNumberOrUnavailable(m.successfulRequests)} / ${formatNumberOrUnavailable(m.http4xx)} / ${formatNumberOrUnavailable(m.http5xx)}`
                      : 'Unavailable';
                    return `
                      <tr class="clickable-row" data-appsvc-id="${escapeHtml(r.id)}">
                        <td><strong>${escapeHtml(r.name)}</strong><div style="font-size:10.5px; color:var(--text-muted);">${escapeHtml(r.classificationReason)}</div></td>
                        <td>${escapeHtml(r.resourceGroup)}</td>
                        <td>${escapeHtml(r.region)}</td>
                        <td><span class="badge badge-blue">${escapeHtml(r.environment)}</span></td>
                        <td>${urlHtml}</td>
                        <td><span class="badge ${stClass}">${escapeHtml(r.status)}</span></td>
                        <td><strong>${formatNumberOrUnavailable(m.totalRequests)}</strong></td>
                        <td>${escapeHtml(codeSplit)}</td>
                        <td>${m.avgResponseTimeMs !== null && m.avgResponseTimeMs !== undefined ? `${m.avgResponseTimeMs} ms` : 'Unavailable'}</td>
                      </tr>
                    `;
                  }).join('')}
                </tbody>
              </table>
            </div>
          `;
        };

        const renderDbTable = (rows) => {
          if (!rows.length) {
            return `<div style="padding:12px 16px; font-size:12px; color:var(--text-muted);">No Databases matching current filters.</div>`;
          }
          return `
            <div class="portal-table-wrapper">
              <table class="portal-table">
                <thead>
                  <tr>
                    <th>DATABASE NAME</th>
                    <th>SERVER NAME</th>
                    <th>RESOURCE GROUP</th>
                    <th>AZURE REGION</th>
                    <th>ENVIRONMENT</th>
                    <th>STATUS</th>
                    <th>SUPPORTED HIT / QUERY METRICS</th>
                  </tr>
                </thead>
                <tbody>
                  ${rows.map(r => {
                    const m = r.metrics || {};
                    const st = String(r.status || '');
                    const stClass = st.toLowerCase() === 'online' || st.toLowerCase() === 'available' || st.toLowerCase() === 'ready' ? 'badge-succeeded' : 'badge-canceled';
                    const metricParts = [];
                    if (m.totalDbRequests !== null && m.totalDbRequests !== undefined) metricParts.push(`Requests: ${m.totalDbRequests.toLocaleString()}`);
                    if (m.connectionSuccess !== null && m.connectionSuccess !== undefined) metricParts.push(`Conn OK: ${m.connectionSuccess.toLocaleString()}`);
                    if (m.connectionFailed !== null && m.connectionFailed !== undefined) metricParts.push(`Conn Fail: ${m.connectionFailed.toLocaleString()}`);
                    if (m.avgDtuPct !== null && m.avgDtuPct !== undefined) metricParts.push(`DTU: ${m.avgDtuPct}%`);
                    if (m.avgCpuPct !== null && m.avgCpuPct !== undefined) metricParts.push(`CPU: ${m.avgCpuPct}%`);
                    const metricText = metricParts.length ? metricParts.join(' · ') : 'Unavailable';

                    return `
                      <tr class="clickable-row" data-appsvc-id="${escapeHtml(r.id)}">
                        <td><strong>${escapeHtml(r.name)}</strong></td>
                        <td>${escapeHtml(r.serverName || '—')}</td>
                        <td>${escapeHtml(r.resourceGroup)}</td>
                        <td>${escapeHtml(r.region)}</td>
                        <td><span class="badge badge-blue">${escapeHtml(r.environment)}</span></td>
                        <td><span class="badge ${stClass}">${escapeHtml(r.status)}</span></td>
                        <td>${escapeHtml(metricText)}</td>
                      </tr>
                    `;
                  }).join('')}
                </tbody>
              </table>
            </div>
          `;
        };

        return `
          <div class="mod-table-card app-svc-project-card" style="margin-bottom:14px;">
            <button type="button" class="app-svc-proj-accordion-btn" data-project-toggle="${escapeHtml(proj.project)}" aria-expanded="${isOpen ? 'true' : 'false'}" style="width:100%; display:flex; align-items:center; justify-content:space-between; gap:12px; padding:12px 16px; background:var(--azure-surface-alt); border:0; border-bottom:${isOpen ? '1px solid var(--azure-border)' : '0'}; cursor:pointer; text-align:left; flex-wrap:wrap;">
              <div style="display:flex; align-items:center; gap:10px;">
                <span style="font-size:12px; color:var(--azure-blue); font-weight:700;">${isOpen ? '▼' : '▶'}</span>
                <strong style="font-size:14px; color:var(--text-main);">${escapeHtml(proj.project)}</strong>
                <span class="badge badge-blue">${totalRes} Resources</span>
              </div>
              <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; font-size:11.5px;">
                <span class="mod-chip chip-blue">${proj.apiApps.length} API</span>
                <span class="mod-chip chip-purple">${proj.uiApps.length} UI</span>
                <span class="mod-chip chip-green">${proj.databases.length} Databases</span>
                <span class="az-badge-health">${escapeHtml(hitsLabel)}</span>
              </div>
            </button>
            <div class="${isOpen ? '' : 'hidden'}" data-project-panel="${pIdx}">
              <div style="padding:10px 16px 4px; font-size:12px; font-weight:700; color:var(--text-secondary);">API App Services (${proj.apiApps.length})</div>
              ${renderAppTable(proj.apiApps, 'API App Services')}
              <div style="padding:12px 16px 4px; font-size:12px; font-weight:700; color:var(--text-secondary); border-top:1px solid var(--azure-border);">UI App Services (${proj.uiApps.length})</div>
              ${renderAppTable(proj.uiApps, 'UI App Services')}
              <div style="padding:12px 16px 4px; font-size:12px; font-weight:700; color:var(--text-secondary); border-top:1px solid var(--azure-border);">Databases (${proj.databases.length})</div>
              ${renderDbTable(proj.databases)}
            </div>
          </div>
        `;
      }).join('');

      container.querySelectorAll('[data-project-toggle]').forEach(btn => {
        btn.addEventListener('click', () => {
          const pName = btn.getAttribute('data-project-toggle');
          if (this.expandedProjects.has(pName)) this.expandedProjects.delete(pName);
          else this.expandedProjects.add(pName);
          this.applyFiltersAndRender();
        });
      });

      container.querySelectorAll('[data-appsvc-id]').forEach(row => {
        row.addEventListener('click', () => {
          const id = row.getAttribute('data-appsvc-id');
          const res = this.allResources.find(r => r.id === id);
          if (res) this.openResourceBlade(res);
        });
      });
    },

    openResourceBlade(r) {
      if (!global.BladeController) return;
      const m = r.metrics || {};
      const portalUrl = r.azurePortalUrl || (r.armId && String(r.armId).startsWith('/subscriptions/') ? sanitizeUrl(`https://portal.azure.com/#resource${r.armId}`, '') : '');
      const httpsText = r.httpsOnly === true ? 'Enabled (HTTPS Only)' : (r.httpsOnly === false ? 'Disabled (HTTP Allowed)' : 'Unavailable');
      global.BladeController.openBlade({
        title: r.name,
        subtitle: `${r.project} • ${r.resourceType} • ${r.environment}`,
        breadcrumbProject: r.project,
        breadcrumbResource: `${r.resourceType} Resource`,
        adoUrl: r.url || undefined,
        azurePortalUrl: portalUrl || undefined,
        rawData: r,
        renderers: {
          overview: () => `
            <div class="blade-section">
              <div class="blade-section-title">Azure Resource Metadata</div>
              <div class="blade-kv-list">
                <div class="blade-kv-row"><span class="blade-kv-key">Project</span><span class="blade-kv-val">${escapeHtml(r.project)}</span></div>
                <div class="blade-kv-row"><span class="blade-kv-key">Resource Type</span><span class="blade-kv-val">${escapeHtml(r.resourceType)} (${escapeHtml(r.classificationReason)})</span></div>
                <div class="blade-kv-row"><span class="blade-kv-key">Resource Group</span><span class="blade-kv-val">${escapeHtml(r.resourceGroup)}</span></div>
                <div class="blade-kv-row"><span class="blade-kv-key">Azure Region</span><span class="blade-kv-val">${escapeHtml(r.region)}</span></div>
                <div class="blade-kv-row"><span class="blade-kv-key">Environment</span><span class="blade-kv-val">${escapeHtml(r.environment)}</span></div>
                <div class="blade-kv-row"><span class="blade-kv-key">Status</span><span class="blade-kv-val">${escapeHtml(r.status)}</span></div>
                ${r.resourceType !== 'Database' ? `<div class="blade-kv-row"><span class="blade-kv-key">HTTPS-Only Posture</span><span class="blade-kv-val">${escapeHtml(httpsText)}</span></div>` : ''}
                ${r.minTlsVersion ? `<div class="blade-kv-row"><span class="blade-kv-key">Minimum TLS Version</span><span class="blade-kv-val">TLS ${escapeHtml(r.minTlsVersion)}</span></div>` : ''}
                ${r.runtimeStack ? `<div class="blade-kv-row"><span class="blade-kv-key">Runtime Stack</span><span class="blade-kv-val">${escapeHtml(r.runtimeStack)}</span></div>` : ''}
                ${r.serverName ? `<div class="blade-kv-row"><span class="blade-kv-key">Server Name</span><span class="blade-kv-val">${escapeHtml(r.serverName)}</span></div>` : ''}
                ${r.hostname ? `<div class="blade-kv-row"><span class="blade-kv-key">Hostname</span><span class="blade-kv-val">${escapeHtml(r.hostname)}</span></div>` : ''}
                ${portalUrl ? `<div class="blade-kv-row"><span class="blade-kv-key">Azure Portal</span><span class="blade-kv-val"><a href="${escapeHtml(portalUrl)}" target="_blank" rel="noopener noreferrer" style="color:var(--azure-blue); font-weight:600;">Open in Azure Portal ↗</a></span></div>` : ''}
                <div class="blade-kv-row"><span class="blade-kv-key">Discovery Source</span><span class="blade-kv-val">${escapeHtml(r.source)}</span></div>
              </div>
            </div>
            <div class="blade-section">
              <div class="blade-section-title">Hit &amp; Usage Analytics</div>
              <div class="blade-kv-list">
                <div class="blade-kv-row"><span class="blade-kv-key">Total Hits / Requests</span><span class="blade-kv-val">${escapeHtml(formatNumberOrUnavailable(m.totalRequests ?? m.totalDbRequests ?? m.connectionSuccess))}</span></div>
                <div class="blade-kv-row"><span class="blade-kv-key">Successful Requests</span><span class="blade-kv-val">${escapeHtml(formatNumberOrUnavailable(m.successfulRequests))}</span></div>
                <div class="blade-kv-row"><span class="blade-kv-key">Failed Requests</span><span class="blade-kv-val">${escapeHtml(formatNumberOrUnavailable(m.failedRequests))}</span></div>
                <div class="blade-kv-row"><span class="blade-kv-key">HTTP 4xx Responses</span><span class="blade-kv-val">${escapeHtml(formatNumberOrUnavailable(m.http4xx))}</span></div>
                <div class="blade-kv-row"><span class="blade-kv-key">HTTP 5xx Responses</span><span class="blade-kv-val">${escapeHtml(formatNumberOrUnavailable(m.http5xx))}</span></div>
                <div class="blade-kv-row"><span class="blade-kv-key">Average Response Time</span><span class="blade-kv-val">${m.avgResponseTimeMs !== null && m.avgResponseTimeMs !== undefined ? `${m.avgResponseTimeMs} ms` : 'Unavailable'}</span></div>
              </div>
            </div>
          `,
          logs: async () => {
            const armHeader = global.AzdoSecurity?.AzureMonitorAuth?.getArmAuthHeader?.() || '';
            const aiCreds = global.AzdoSecurity?.AzureMonitorAuth?.getAppInsightsCredentials?.();
            const sections = [];

            if (armHeader && r.armId && String(r.armId).startsWith('/subscriptions/') && r.resourceType !== 'Database') {
              const slotsData = await this.fetchArmJson(`https://management.azure.com${r.armId}/slots?api-version=2023-12-01`, armHeader);
              const slots = Array.isArray(slotsData?.value) ? slotsData.value : [];
              sections.push(`
                <div class="blade-section">
                  <div class="blade-section-title">Deployment Slots (${slots.length})</div>
                  ${slots.length ? slots.map(s => {
                    const slotHost = s.properties?.defaultHostName || '';
                    return `<div class="blade-kv-row"><span class="blade-kv-key">${escapeHtml(String(s.name || '').split('/').pop())}</span><span class="blade-kv-val">${escapeHtml(s.properties?.state || 'Unknown')}${slotHost ? ` · ${escapeHtml(slotHost)}` : ''}</span></div>`;
                  }).join('') : '<div style="font-size:12px; color:var(--text-muted);">No deployment slots configured for this App Service.</div>'}
                </div>
              `);
            }

            if (aiCreds?.configured && r.resourceType !== 'Database') {
              const safeRole = String(r.name || '').replace(/['"\\]/g, '');
              const kql = `requests | where cloud_RoleName =~ '${safeRole}' and success == false | summarize failures=count(), avgMs=round(avg(duration), 1) by name, resultCode | top 5 by failures desc`;
              try {
                const aiRes = await fetch(`https://api.applicationinsights.io/v1/apps/${encodeURIComponent(aiCreds.appId)}/query?query=${encodeURIComponent(kql)}`, {
                  headers: aiCreds.getHeaders()
                });
                if (aiRes.ok) {
                  const aiJson = await aiRes.json();
                  const tbl = (aiJson.tables || [])[0];
                  const cols = (tbl?.columns || []).map(c => c.name);
                  const rows = tbl?.rows || [];
                  const nIdx = cols.indexOf('name');
                  const cIdx = cols.indexOf('resultCode');
                  const fIdx = cols.indexOf('failures');
                  const dIdx = cols.indexOf('avgMs');
                  sections.push(`
                    <div class="blade-section">
                      <div class="blade-section-title">Top Failing Operations (Application Insights)</div>
                      ${rows.length ? `<div class="blade-kv-list">${rows.map(row => `
                        <div class="blade-kv-row">
                          <span class="blade-kv-key">${escapeHtml(row[nIdx] || 'Operation')} (${escapeHtml(row[cIdx] || 'Err')})</span>
                          <span class="blade-kv-val">${Number(row[fIdx] || 0).toLocaleString()} fails · ${Number(row[dIdx] || 0)} ms avg</span>
                        </div>`).join('')}</div>` : '<div style="font-size:12px; color:var(--text-muted);">No failed requests recorded in Application Insights for this role.</div>'}
                    </div>
                  `);
                }
              } catch (_) { }
            }

            if (!sections.length) {
              return `<div class="blade-section"><div class="blade-section-title">Deployment Slots &amp; Error Diagnostics</div><p style="font-size:12.5px; color:var(--text-muted);">Unavailable — Connect a session ARM token (for deployment slots) or Application Insights App ID &amp; API Key (for failing endpoint traces).</p></div>`;
            }
            return sections.join('');
          }
        }
      });
    },

    exportCsv() {
      if (!this.allResources || this.allResources.length === 0) {
        global.HubApp?.setStatus?.('Click "Load Resources & Hits" first before exporting CSV.', 'warning');
        return;
      }
      const safe = (v) => global.AzdoSecurity ? global.AzdoSecurity.sanitizeCsvCell(v) : String(v ?? '');
      const headers = ['Project', 'Resource Type', 'Name', 'Server Name', 'Resource Group', 'Azure Region', 'Environment', 'Hostname/URL', 'Status', 'Total Hits', 'Successful', 'Failed', 'HTTP 4xx', 'HTTP 5xx', 'Avg Latency (ms)', 'Source'];
      const rows = (this.allResources || []).map(r => {
        const m = r.metrics || {};
        return [
          r.project, r.resourceType, r.name, r.serverName || '', r.resourceGroup, r.region,
          r.environment, r.url || r.hostname || '', r.status,
          m.totalRequests ?? m.totalDbRequests ?? m.connectionSuccess ?? 'Unavailable',
          m.successfulRequests ?? 'Unavailable',
          m.failedRequests ?? 'Unavailable',
          m.http4xx ?? 'Unavailable',
          m.http5xx ?? 'Unavailable',
          m.avgResponseTimeMs ?? 'Unavailable',
          r.source
        ].map(safe);
      });
      const csv = [headers.join(','), ...rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(','))].join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `azure-app-services-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(a.href); }, 100);
    },

    exportXlsx() {
      if (!global.AzdoExport?.downloadXlsx) return;
      if (!this.allResources || this.allResources.length === 0) {
        global.HubApp?.setStatus?.('Click "Load Resources & Hits" first before exporting Excel.', 'warning');
        return;
      }
      const projHeaders = ['Project', 'API App Services', 'UI App Services', 'Databases', 'Total Resources', 'Total Hits'];
      const projRows = (this.projectsData || []).map(p => [
        p.project, p.apiApps.length, p.uiApps.length, p.databases.length,
        p.apiApps.length + p.uiApps.length + p.databases.length,
        p.hasHitsMetric ? p.totalHits : 'Unavailable'
      ]);
      const resHeaders = ['Project', 'Type', 'Name', 'Server', 'Resource Group', 'Region', 'Environment', 'Hostname', 'Status', 'Total Hits', 'Successful', 'Failed', '4xx', '5xx', 'Avg Latency (ms)'];
      const resRows = (this.allResources || []).map(r => {
        const m = r.metrics || {};
        return [
          r.project, r.resourceType, r.name, r.serverName || '', r.resourceGroup, r.region, r.environment,
          r.hostname || '', r.status, m.totalRequests ?? m.totalDbRequests ?? m.connectionSuccess ?? 'Unavailable',
          m.successfulRequests ?? 'Unavailable', m.failedRequests ?? 'Unavailable',
          m.http4xx ?? 'Unavailable', m.http5xx ?? 'Unavailable', m.avgResponseTimeMs ?? 'Unavailable'
        ];
      });
      global.AzdoExport.downloadXlsx([
        { name: 'Project Summary', headers: projHeaders, rows: projRows },
        { name: 'App Services & DBs', headers: resHeaders, rows: resRows }
      ], `azure-app-services-${new Date().toISOString().slice(0, 10)}.xlsx`);
    }
  };

  global.AppServicesModule = AppServicesModule;
})(window);
