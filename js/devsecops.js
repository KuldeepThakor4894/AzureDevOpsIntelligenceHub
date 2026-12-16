// Azure DevOps Intelligence Hub - DevSecOps Security Intelligence Module
(function (global) {
  'use strict';

  const SEVERITY_ORDER = { critical: 4, high: 3, medium: 2, low: 1, info: 0 };

  function normalizeSeverity(raw) {
    const s = String(raw || '').toLowerCase();
    if (s.includes('crit')) return 'critical';
    if (s.includes('high') || s.includes('error')) return 'high';
    if (s.includes('med') || s.includes('warn')) return 'medium';
    if (s.includes('low') || s.includes('note')) return 'low';
    return 'medium';
  }

  function classifyDomainFromScanner(text, alertType) {
    const a = String(alertType || '').toLowerCase();
    if (a === 'secret' || a === 'secrets') return 'Secret Scanning';
    if (a === 'dependency' || a === 'dependencies') return 'Dependency Vulnerability';
    if (a === 'code' || a === 'sast') return 'SAST (Code Analysis)';

    const t = String(text || '').toLowerCase();
    if (t.includes('trivy') || t.includes('aqua') || t.includes('clair') || t.includes('grype') || t.includes('container') || t.includes('docker') || t.includes('acr')) {
      return 'Container Vulnerability';
    }
    if (t.includes('checkov') || t.includes('tfsec') || t.includes('terrascan') || t.includes('kics') || t.includes('bicep') || t.includes('arm') || t.includes('iac') || t.includes('terraform')) {
      return 'IaC Security';
    }
    if (t.includes('credscan') || t.includes('gitleaks') || t.includes('trufflehog') || t.includes('secret')) {
      return 'Secret Scanning';
    }
    if (t.includes('dependency') || t.includes('npm audit') || t.includes('whitesource') || t.includes('mend') || t.includes('snyk') || t.includes('owasp') || t.includes('dependabot')) {
      return 'Dependency Vulnerability';
    }
    return 'SAST (Code Analysis)';
  }

  global.DevSecOpsModule = {
    findings: [],
    filteredFindings: [],
    recommendations: [],
    integrationStatus: {},
    lastSummary: null,
    severityChart: null,
    trendChart: null,
    searchTerm: '',
    severityFilter: 'all',
    domainFilter: 'all',
    index: 0,
    pageSize: 25,

    escapeHtml(str) {
      return global.AzdoSecurity ? global.AzdoSecurity.escapeHtml(str) : String(str ?? '');
    },

    // Pure analyzer combining ONLY authentic data returned by official Azure DevOps APIs
    analyzeSecurityPosture({
      project,
      repos = [],
      policyConfigs = [],
      endpoints = [],
      endpointPermissions = {},
      advSecAlerts = [],
      advSecStatus = { available: false, reason: 'Not queried' },
      pipelineScanners = [],
      sarifFindings = []
    }) {
      const findings = [];
      const integrations = {
        branchPolicies: { available: true, count: (repos || []).length, status: 'Active' },
        serviceConnections: { available: true, count: (endpoints || []).length, status: 'Active' },
        advancedSecurity: {
          available: !!advSecStatus.available,
          status: advSecStatus.available ? 'Authorized & Connected' : (advSecStatus.reason || 'Unavailable / Not Enabled')
        },
        containerAndIac: {
          available: pipelineScanners.length > 0 || sarifFindings.length > 0,
          scannersDetected: pipelineScanners,
          status: (pipelineScanners.length > 0 || sarifFindings.length > 0)
            ? `Detected (${pipelineScanners.join(', ')})`
            : 'No authorized Container/IaC scanner tasks detected in recent builds'
        }
      };

      // 1. Branch Protection Compliance Findings
      const activeRepos = (repos || []).filter(r => !r.isDisabled);
      let compliantRepos = 0;
      activeRepos.forEach(r => {
        const defRef = r.defaultBranch || 'refs/heads/main';
        const defBranch = defRef.replace(/^refs\/heads\//, '');
        const matched = global.RepoModule
          ? global.RepoModule.getMatchingPoliciesForBranch(r.id, defBranch, policyConfigs || [], defRef)
          : [];
        const blocking = matched.filter(p => p.isEnabled !== false && p.isBlocking);
        const hasReviewerPolicy = blocking.some(p => (p.type?.displayName || '').toLowerCase().includes('reviewer'));

        if (blocking.length > 0 && hasReviewerPolicy) {
          compliantRepos++;
        } else {
          findings.push({
            id: `bp-${r.id}`,
            domain: 'Branch Protection',
            severity: blocking.length === 0 ? 'high' : 'medium',
            state: 'active',
            title: blocking.length === 0
              ? `Unprotected default branch "${defBranch}" in repository "${r.name}"`
              : `Default branch "${defBranch}" in "${r.name}" lacks blocking minimum-reviewer policy`,
            resource: `${r.name} (${defBranch})`,
            source: 'Azure Repos Branch Policies',
            firstSeen: r.project?.lastUpdateTime || null,
            fixedDate: null,
            remediation: `Configure an enabled, blocking Minimum Number of Reviewers (>= 2) and Build Validation policy on "${defBranch}" in ${r.name}.`
          });
        }
      });

      // 2. Service Connection Risk Findings
      (endpoints || []).forEach(ep => {
        const scheme = String(ep.authorization?.scheme || 'None');
        const schemeLower = scheme.toLowerCase();
        const dataMap = ep.data || {};
        const params = ep.authorization?.parameters || {};
        const rawExp = dataMap.spnKeyExpirationDate || dataMap.expirationDate || params.expirationDate || null;
        const expDate = rawExp ? new Date(rawExp) : null;
        const isExpired = expDate && !isNaN(expDate.getTime()) && expDate.getTime() < Date.now();
        const isExpiringSoon = expDate && !isNaN(expDate.getTime()) && !isExpired && (expDate.getTime() - Date.now()) < (30 * 24 * 60 * 60 * 1000);
        const perm = endpointPermissions[ep.id];
        const allowAll = perm ? !!perm.allPipelines?.authorized : false;

        if (isExpired) {
          findings.push({
            id: `sc-exp-${ep.id}`,
            domain: 'Service Connection Risk',
            severity: 'critical',
            state: 'active',
            title: `Expired credentials on service connection "${ep.name}" (${ep.type})`,
            resource: ep.name,
            source: 'Service Endpoints API',
            firstSeen: ep.modifiedOn || ep.createdOn || null,
            fixedDate: null,
            remediation: `Rotate credentials or migrate "${ep.name}" to passwordless Workload Identity Federation (OIDC).`
          });
        } else if (isExpiringSoon) {
          findings.push({
            id: `sc-soon-${ep.id}`,
            domain: 'Service Connection Risk',
            severity: 'high',
            state: 'active',
            title: `Credentials expiring within 30 days on "${ep.name}"`,
            resource: ep.name,
            source: 'Service Endpoints API',
            firstSeen: ep.modifiedOn || ep.createdOn || null,
            fixedDate: null,
            remediation: `Schedule credential rotation or migrate "${ep.name}" to Workload Identity Federation before ${expDate.toLocaleDateString()}.`
          });
        }

        if (allowAll) {
          findings.push({
            id: `sc-all-${ep.id}`,
            domain: 'Service Connection Risk',
            severity: 'high',
            state: 'active',
            title: `Service connection "${ep.name}" grants unrestricted access to ALL pipelines`,
            resource: ep.name,
            source: 'Pipeline Endpoint Permissions API',
            firstSeen: ep.modifiedOn || ep.createdOn || null,
            fixedDate: null,
            remediation: `Disable "Grant access permission to all pipelines" on "${ep.name}" and restrict access to explicit approved pipelines.`
          });
        }

        if ((ep.type || '').toLowerCase().includes('azurerm') && schemeLower.includes('serviceprincipal') && !schemeLower.includes('workloadidentity') && !schemeLower.includes('federation')) {
          findings.push({
            id: `sc-spn-${ep.id}`,
            domain: 'Service Connection Risk',
            severity: 'medium',
            state: 'active',
            title: `ARM connection "${ep.name}" uses static Service Principal secret instead of OIDC Federation`,
            resource: ep.name,
            source: 'Service Endpoints API',
            firstSeen: ep.createdOn || null,
            fixedDate: null,
            remediation: `Convert "${ep.name}" from static secret to Workload Identity Federation (OIDC) to eliminate stored secrets.`
          });
        }
      });

      // 3. GitHub Advanced Security for Azure DevOps Alerts (Secret, Dependency, SAST)
      (advSecAlerts || []).forEach(al => {
        const domain = classifyDomainFromScanner(al.tools?.[0]?.name || '', al.alertType);
        const sev = normalizeSeverity(al.severity);
        const rawState = String(al.state || 'active').toLowerCase();
        const state = rawState === 'fixed' ? 'fixed' : (rawState === 'dismissed' ? 'dismissed' : 'active');
        findings.push({
          id: `advsec-${al.alertId || Math.random().toString(36).slice(2)}`,
          domain,
          severity: sev,
          state,
          title: al.title || al.rule?.friendlyName || `${domain} alert #${al.alertId}`,
          resource: `${al.repositoryName || project}${al.physicalLocations?.[0]?.filePath ? ' :: ' + al.physicalLocations[0].filePath : ''}`,
          source: `GitHub Advanced Security (${al.tools?.[0]?.name || al.alertType || 'AdvSec'})`,
          firstSeen: al.firstSeenDate || al.introducedDate || null,
          fixedDate: al.fixedDate || al.dismissedDate || null,
          remediation: al.rule?.helpMessage || al.rule?.description || `Review and remediate alert #${al.alertId} in Azure DevOps Advanced Security.`
        });
      });

      // 4. Pipeline SARIF / Container / IaC Findings (only if authentic scanner outputs exist)
      (sarifFindings || []).forEach((sf, idx) => {
        const domain = classifyDomainFromScanner(sf.toolName || sf.ruleId, sf.alertType);
        findings.push({
          id: `sarif-${sf.buildId || 'b'}-${idx}`,
          domain,
          severity: normalizeSeverity(sf.severity),
          state: sf.state === 'fixed' ? 'fixed' : 'active',
          title: sf.message || sf.ruleId || 'Security Scanner Finding',
          resource: sf.location || sf.buildNumber || project,
          source: sf.toolName || 'Pipeline Security Scan',
          firstSeen: sf.timestamp || null,
          fixedDate: null,
          remediation: sf.helpUri ? `Follow scanner guidance (${sf.ruleId || 'rule'}) at ${sf.helpUri}` : `Address finding reported by ${sf.toolName || 'pipeline scanner'} in ${sf.location || 'build'}.`
        });
      });

      // 5. Severity counts, Domain counts, Remediation & Trend aggregation
      const bySeverity = { critical: 0, high: 0, medium: 0, low: 0 };
      const byDomain = {};
      let activeCount = 0;
      let fixedCount = 0;
      let dismissedCount = 0;

      findings.forEach(f => {
        if (f.state === 'fixed') fixedCount++;
        else if (f.state === 'dismissed') dismissedCount++;
        else {
          activeCount++;
          bySeverity[f.severity] = (bySeverity[f.severity] || 0) + 1;
        }
        byDomain[f.domain] = (byDomain[f.domain] || 0) + 1;
      });

      const totalFindings = findings.length;
      const remediationRatePct = totalFindings > 0 ? Math.round(((fixedCount + dismissedCount) / totalFindings) * 1000) / 10 : null;
      const branchCompliancePct = activeRepos.length > 0 ? Math.round((compliantRepos / activeRepos.length) * 1000) / 10 : null;

      // Build authentic vulnerability trend by date (only from items with real timestamps)
      const trendMap = new Map();
      findings.forEach(f => {
        if (f.firstSeen) {
          const d = new Date(f.firstSeen);
          if (!isNaN(d.getTime())) {
            const key = d.toISOString().slice(0, 10);
            if (!trendMap.has(key)) trendMap.set(key, { opened: 0, remediated: 0 });
            trendMap.get(key).opened++;
          }
        }
        if (f.fixedDate) {
          const fd = new Date(f.fixedDate);
          if (!isNaN(fd.getTime())) {
            const key = fd.toISOString().slice(0, 10);
            if (!trendMap.has(key)) trendMap.set(key, { opened: 0, remediated: 0 });
            trendMap.get(key).remediated++;
          }
        }
      });

      // 6. Evidence-based Recommendations derived strictly from observed findings
      const recommendations = [];
      const activeFindingsSorted = findings
        .filter(f => f.state === 'active')
        .sort((a, b) => (SEVERITY_ORDER[b.severity] || 0) - (SEVERITY_ORDER[a.severity] || 0));

      const seenRecKeys = new Set();
      activeFindingsSorted.forEach(f => {
        const recKey = `${f.domain}:${f.remediation}`;
        if (!seenRecKeys.has(recKey) && recommendations.length < 10) {
          seenRecKeys.add(recKey);
          recommendations.push({
            severity: f.severity,
            domain: f.domain,
            evidence: f.title,
            action: f.remediation
          });
        }
      });

      if (!integrations.advancedSecurity.available) {
        recommendations.push({
          severity: 'info',
          domain: 'Integration Coverage',
          evidence: `GitHub Advanced Security for Azure DevOps status: ${integrations.advancedSecurity.status}`,
          action: 'Enable GitHub Advanced Security for Azure DevOps (or grant Security Alerts Read permission) to surface code, secret, and dependency alerts.'
        });
      }

      findings.sort((a, b) => (SEVERITY_ORDER[b.severity] || 0) - (SEVERITY_ORDER[a.severity] || 0));

      return {
        project,
        totalFindings,
        activeCount,
        fixedCount,
        dismissedCount,
        remediationRatePct,
        branchCompliancePct,
        compliantRepos,
        totalRepos: activeRepos.length,
        bySeverity,
        byDomain,
        trendEntries: Array.from(trendMap.entries()).sort((a, b) => a[0].localeCompare(b[0])),
        integrations,
        findings,
        recommendations
      };
    },

    async fetch(org, project) {
      const cleanOrg = global.AzdoSecurity ? global.AzdoSecurity.sanitizeOrgSlug(org) : org;
      const auth = (global.AzdoSecurity && global.AzdoSecurity.getAuthHeader()) || '';
      if (!cleanOrg || !auth) throw new Error('Authentication session is missing or expired.');
      if (!project) throw new Error('Select a project first.');

      const overlay = document.getElementById('secLoadingOverlay');
      overlay?.classList.remove('hidden');

      const encOrg = encodeURIComponent(cleanOrg);
      const encProj = encodeURIComponent(project);
      const safeFetch = async (url) => {
        try {
          return await global.HubApp.fetchAdoAbsolute(url, auth);
        } catch (_) {
          return null;
        }
      };

      try {
        const [reposRes, polRes, epRes, buildsRes] = await Promise.all([
          safeFetch(`https://dev.azure.com/${encOrg}/${encProj}/_apis/git/repositories?api-version=7.1-preview.1`),
          safeFetch(`https://dev.azure.com/${encOrg}/${encProj}/_apis/policy/configurations?$top=500&api-version=6.0`),
          safeFetch(`https://dev.azure.com/${encOrg}/${encProj}/_apis/serviceendpoint/endpoints?includeFailed=true&includeDetails=true&api-version=7.1-preview.4`),
          safeFetch(`https://dev.azure.com/${encOrg}/${encProj}/_apis/build/builds?queryOrder=queueTimeDescending&$top=20&api-version=6.0`)
        ]);

        const repos = reposRes?.value || [];
        const policyConfigs = polRes?.value || [];
        const endpoints = epRes?.value || [];
        const builds = buildsRes?.value || [];

        // Pipeline Permissions on Endpoints
        const endpointPermissions = {};
        await Promise.all(endpoints.slice(0, 15).map(async (ep) => {
          if (!ep.id) return;
          const pRes = await safeFetch(`https://dev.azure.com/${encOrg}/${encProj}/_apis/pipelines/pipelinePermissions/endpoint/${encodeURIComponent(ep.id)}?api-version=7.1-preview.1`);
          if (pRes) endpointPermissions[ep.id] = pRes;
        }));

        // Official GitHub Advanced Security for Azure DevOps Alerts API (per repo)
        const advSecAlerts = [];
        let advSecAvailable = false;
        let advSecReason = 'Not enabled or unauthorized (HTTP 403/404)';

        await Promise.all(repos.slice(0, 10).map(async (r) => {
          try {
            const url = `https://advsec.dev.azure.com/${encOrg}/${encProj}/_apis/alert/repositories/${encodeURIComponent(r.id)}/alerts?top=100&api-version=7.2-preview.1`;
            const res = await fetch(url, { headers: { 'Authorization': auth, 'Accept': 'application/json' } });
            if (res.ok) {
              const ct = (res.headers.get('content-type') || '').toLowerCase();
              if (ct.includes('json')) {
                advSecAvailable = true;
                const data = await res.json();
                (data.value || []).forEach(al => advSecAlerts.push({ ...al, repositoryName: r.name }));
              }
            } else if (res.status === 401 || res.status === 403) {
              advSecReason = 'Unauthorized (requires Advanced Security Read Alerts permission)';
            }
          } catch (_) { }
        }));

        // Detect authorized Container / IaC / SAST pipeline security scanners from build timelines
        const scannerSet = new Set();
        const sarifFindings = [];
        await Promise.all(builds.slice(0, 8).map(async (b) => {
          const tl = await safeFetch(`https://dev.azure.com/${encOrg}/${encProj}/_apis/build/builds/${encodeURIComponent(b.id)}/timeline?api-version=7.1-preview.2`);
          const recs = tl?.records || [];
          recs.forEach(rec => {
            const name = String(rec.name || '');
            const lower = name.toLowerCase();
            if (lower.includes('trivy') || lower.includes('checkov') || lower.includes('tfsec') || lower.includes('sonar') || lower.includes('credscan') || lower.includes('gitleaks') || lower.includes('snyk') || lower.includes('sarif')) {
              scannerSet.add(name);
              if (rec.issues && rec.issues.length > 0) {
                rec.issues.forEach(issue => {
                  sarifFindings.push({
                    buildId: b.id,
                    buildNumber: b.buildNumber,
                    toolName: name,
                    severity: issue.type === 'error' ? 'high' : 'medium',
                    message: issue.message,
                    location: issue.data?.sourcePath || b.buildNumber,
                    timestamp: b.finishTime || b.startTime
                  });
                });
              }
            }
          });
        }));

        const summary = this.analyzeSecurityPosture({
          project,
          repos,
          policyConfigs,
          endpoints,
          endpointPermissions,
          advSecAlerts,
          advSecStatus: { available: advSecAvailable, reason: advSecAvailable ? 'Connected' : advSecReason },
          pipelineScanners: Array.from(scannerSet),
          sarifFindings
        });

        this.lastSummary = summary;
        this.findings = summary.findings;
        this.recommendations = summary.recommendations;
        this.integrationStatus = summary.integrations;
        this.index = 0;

        this.renderSummary(summary);
        this.filterAndRender();
        return summary;
      } finally {
        overlay?.classList.add('hidden');
      }
    },

    renderSummary(s) {
      const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
      setTxt('secValCritical', s.bySeverity.critical.toLocaleString());
      setTxt('secValHigh', s.bySeverity.high.toLocaleString());
      setTxt('secValMedium', s.bySeverity.medium.toLocaleString());
      setTxt('secValLow', s.bySeverity.low.toLocaleString());
      setTxt('secValRemediation', s.remediationRatePct !== null ? `${s.remediationRatePct}%` : 'No Findings');
      setTxt('secValPolicyCompliance', s.branchCompliancePct !== null ? `${s.branchCompliancePct}%` : 'Unavailable');

      setTxt('secAdvSecBadge', s.integrations.advancedSecurity.available ? 'AdvSec Connected' : 'AdvSec Unavailable');
      setTxt('secContainerIacBadge', s.integrations.containerAndIac.available ? 'Scanners Detected' : 'No Scanner Detected');
      setTxt('secLastUpdatedText', `Audited: ${new Date().toLocaleTimeString(undefined, { hour12: false })}`);

      // Render Severity Chart
      const sevCanvas = document.getElementById('secSeverityCanvas');
      if (sevCanvas) {
        if (this.severityChart) this.severityChart.destroy();
        const isDark = document.body.classList.contains('theme-dark');
        this.severityChart = new Chart(sevCanvas.getContext('2d'), {
          type: 'doughnut',
          data: {
            labels: ['Critical', 'High', 'Medium', 'Low'],
            datasets: [{
              data: [s.bySeverity.critical, s.bySeverity.high, s.bySeverity.medium, s.bySeverity.low],
              backgroundColor: ['#991b1b', '#d13438', '#ea580c', '#0284c7'],
              borderColor: isDark ? '#1e293b' : '#ffffff',
              borderWidth: 2
            }]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { position: 'bottom', labels: { color: isDark ? '#94a3b8' : '#475569', font: { size: 11 } } } }
          }
        });
      }

      // Render Vulnerability Trend Chart (only when real dated findings exist)
      const trendCanvas = document.getElementById('secTrendCanvas');
      const trendNotice = document.getElementById('secTrendNotice');
      if (this.trendChart) {
        this.trendChart.destroy();
        this.trendChart = null;
      }
      if (!s.trendEntries.length) {
        if (trendNotice) {
          trendNotice.innerHTML = '<strong>Insufficient Historical Trend Data</strong><span style="font-size:11.5px; color:var(--text-muted); margin-top:4px;">No dated security findings or Advanced Security history available for trend plotting.</span>';
          trendNotice.classList.remove('hidden');
        }
      } else {
        trendNotice?.classList.add('hidden');
        if (trendCanvas) {
          const isDark = document.body.classList.contains('theme-dark');
          const textColor = isDark ? '#94a3b8' : '#64748b';
          this.trendChart = new Chart(trendCanvas.getContext('2d'), {
            type: 'line',
            data: {
              labels: s.trendEntries.map(([d]) => d),
              datasets: [
                { label: 'Findings Detected', data: s.trendEntries.map(([, v]) => v.opened), borderColor: '#d13438', backgroundColor: 'rgba(209,52,56,0.12)', fill: true },
                { label: 'Remediated / Fixed', data: s.trendEntries.map(([, v]) => v.remediated), borderColor: '#107c10', backgroundColor: 'rgba(16,124,16,0.12)', fill: true }
              ]
            },
            options: {
              responsive: true,
              maintainAspectRatio: false,
              plugins: { legend: { labels: { color: textColor, font: { size: 11 } } } },
              scales: {
                x: { grid: { display: false }, ticks: { color: textColor, font: { size: 10 } } },
                y: { beginAtZero: true, ticks: { color: textColor, precision: 0, font: { size: 10 } } }
              }
            }
          });
        }
      }

      // Render Evidence-based Recommendations
      const recEl = document.getElementById('secRecommendationsList');
      if (recEl) {
        if (!s.recommendations.length) {
          recEl.innerHTML = '<div style="padding:12px; color:var(--text-muted); font-size:12px;">No active risks identified across authorized security sources.</div>';
        } else {
          recEl.innerHTML = s.recommendations.map(r => `
            <div style="padding:10px 12px; border-bottom:1px solid var(--azure-border); display:flex; flex-direction:column; gap:4px;">
              <div style="display:flex; align-items:center; gap:8px;">
                <span class="badge ${r.severity === 'critical' || r.severity === 'high' ? 'badge-failed' : (r.severity === 'medium' ? 'badge-warning' : 'badge-blue')}">${this.escapeHtml(r.severity.toUpperCase())}</span>
                <strong style="font-size:12.5px;">${this.escapeHtml(r.domain)}</strong>
              </div>
              <div style="font-size:12px; color:var(--text-secondary);"><strong>Evidence:</strong> ${this.escapeHtml(r.evidence)}</div>
              <div style="font-size:12px; color:var(--text-main);"><strong>Recommendation:</strong> ${this.escapeHtml(r.action)}</div>
            </div>
          `).join('');
        }
      }
    },

    filterAndRender(term) {
      if (term !== undefined) this.searchTerm = String(term || '').trim().toLowerCase();
      let list = this.findings || [];
      if (this.severityFilter && this.severityFilter !== 'all') {
        list = list.filter(f => f.severity === this.severityFilter);
      }
      if (this.domainFilter && this.domainFilter !== 'all') {
        list = list.filter(f => f.domain.toLowerCase().includes(this.domainFilter.toLowerCase()));
      }
      if (this.searchTerm) {
        const q = this.searchTerm;
        list = list.filter(f =>
          f.title.toLowerCase().includes(q) ||
          f.domain.toLowerCase().includes(q) ||
          f.resource.toLowerCase().includes(q) ||
          f.source.toLowerCase().includes(q)
        );
      }
      this.filteredFindings = list;
      this.index = 0;
      this.render(false);
    },

    render(append = false) {
      const tbody = document.getElementById('secFindingsTableBody');
      if (!tbody) return;
      if (!append) tbody.innerHTML = '';

      if (!this.filteredFindings.length) {
        tbody.innerHTML = '<tr><td colspan="6" style="padding:28px; text-align:center; color:var(--text-muted);">No security findings match the current filter across authorized integrations.</td></tr>';
        return;
      }

      const slice = this.filteredFindings.slice(this.index, this.index + this.pageSize);
      slice.forEach((f, localIdx) => {
        const globalIdx = this.index + localIdx;
        const tr = document.createElement('tr');
        tr.style.cursor = 'pointer';
        const sevBadge = f.severity === 'critical' || f.severity === 'high'
          ? `<span class="badge badge-failed">${this.escapeHtml(f.severity.toUpperCase())}</span>`
          : (f.severity === 'medium' ? `<span class="badge badge-warning">MEDIUM</span>` : `<span class="badge badge-blue">${this.escapeHtml(f.severity.toUpperCase())}</span>`);
        const stBadge = f.state === 'fixed'
          ? '<span class="badge badge-succeeded">Fixed</span>'
          : (f.state === 'dismissed' ? '<span class="badge badge-canceled">Dismissed</span>' : '<span class="badge badge-inprogress">Active</span>');

        tr.innerHTML = `
          <td>${sevBadge}</td>
          <td><strong>${this.escapeHtml(f.domain)}</strong></td>
          <td>${this.escapeHtml(f.title)}</td>
          <td><code>${this.escapeHtml(f.resource)}</code></td>
          <td>${stBadge}</td>
          <td style="font-size:11.5px; color:var(--text-muted);">${this.escapeHtml(f.source)}</td>
        `;
        tr.addEventListener('click', () => {
          global.BladeController?.openBlade({
            title: f.title,
            subtitle: `${f.domain} • ${f.source}`,
            breadcrumbProject: this.lastSummary?.project || 'Project',
            breadcrumbResource: `DevSecOps > ${f.domain}`,
            rawData: f,
            renderers: {
              overview: () => `
                <div class="blade-section">
                  <div class="blade-section-title">Finding Evidence &amp; Remediation</div>
                  <div class="blade-kv-grid">
                    <div class="blade-kv-item"><span class="blade-kv-label">DOMAIN</span><span class="blade-kv-value">${this.escapeHtml(f.domain)}</span></div>
                    <div class="blade-kv-item"><span class="blade-kv-label">SEVERITY</span><span class="blade-kv-value">${sevBadge}</span></div>
                    <div class="blade-kv-item"><span class="blade-kv-label">STATUS</span><span class="blade-kv-value">${stBadge}</span></div>
                    <div class="blade-kv-item"><span class="blade-kv-label">SOURCE</span><span class="blade-kv-value">${this.escapeHtml(f.source)}</span></div>
                    <div class="blade-kv-item" style="grid-column:1 / -1;"><span class="blade-kv-label">AFFECTED RESOURCE</span><span class="blade-kv-value"><code>${this.escapeHtml(f.resource)}</code></span></div>
                    <div class="blade-kv-item" style="grid-column:1 / -1;"><span class="blade-kv-label">EVIDENCE-BASED RECOMMENDATION</span><span class="blade-kv-value">${this.escapeHtml(f.remediation)}</span></div>
                  </div>
                </div>
              `
            }
          });
        });
        tbody.appendChild(tr);
      });
      this.index += slice.length;
    },

    exportDevSecOpsExcel() {
      if (!global.AzdoExport?.downloadXlsx) return;
      if (!this.lastSummary) {
        global.HubApp?.setStatus?.('Click "Run Security Audit" first before exporting Excel.', 'warning');
        return;
      }
      const s = this.lastSummary;
      const summaryHeaders = ['Project', 'Audited At', 'Critical', 'High', 'Medium', 'Low', 'Remediation Rate (%)', 'Branch Policy Compliance (%)'];
      const summaryRows = [[
        s.project || '',
        new Date().toISOString(),
        s.severityCounts?.critical ?? 0,
        s.severityCounts?.high ?? 0,
        s.severityCounts?.medium ?? 0,
        s.severityCounts?.low ?? 0,
        s.remediationRatePct ?? 'Unavailable',
        s.branchCompliancePct ?? 'Unavailable'
      ]];
      const findingsHeaders = ['Severity', 'Domain', 'Finding Title', 'Affected Resource', 'Status', 'Source', 'Remediation'];
      const findingsRows = (this.filteredFindings || this.findings || []).map(f => [
        String(f.severity || '').toUpperCase(),
        f.domain || '',
        f.title || '',
        f.resource || '',
        f.state || '',
        f.source || '',
        f.remediation || ''
      ]);
      const cleanProj = String(s.project || 'Project').replace(/[^a-zA-Z0-9_-]/g, '_');
      global.AzdoExport.downloadXlsx([
        { name: 'Security Summary', headers: summaryHeaders, rows: summaryRows },
        { name: 'Security Findings', headers: findingsHeaders, rows: findingsRows }
      ], `AzureDevOps_DevSecOps_${cleanProj}_${new Date().toISOString().slice(0, 10)}.xlsx`);
    }
  };
})(window);
