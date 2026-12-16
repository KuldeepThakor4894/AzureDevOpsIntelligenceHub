// Azure DevOps Intelligence Hub - Executive Intelligence & DORA Metrics Module
(function (global) {
  'use strict';

  // Zero-dependency OpenXML (.xlsx) Store-ZIP Generator (Offline & CWE-1236 Safe)
  const crcTable = (() => {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) {
        c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      }
      t[i] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let crc = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) {
      crc = crcTable[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
    }
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }

  function buildStoreZip(files) {
    const enc = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    files.forEach(file => {
      const nameBytes = enc.encode(file.name);
      const dataBytes = typeof file.content === 'string' ? enc.encode(file.content) : file.content;
      const crc = crc32(dataBytes);

      const lh = new ArrayBuffer(30);
      const lv = new DataView(lh);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true);
      lv.setUint16(8, 0, true);
      lv.setUint16(10, 0, true);
      lv.setUint16(12, 0, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, dataBytes.length, true);
      lv.setUint32(22, dataBytes.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      localParts.push(new Uint8Array(lh), nameBytes, dataBytes);

      const ch = new ArrayBuffer(46);
      const cv = new DataView(ch);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, 0, true);
      cv.setUint16(14, 0, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, dataBytes.length, true);
      cv.setUint32(24, dataBytes.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      centralParts.push(new Uint8Array(ch), nameBytes);

      offset += 30 + nameBytes.length + dataBytes.length;
    });

    const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
    const eocd = new ArrayBuffer(22);
    const ev = new DataView(eocd);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    const totalSize = offset + centralSize + 22;
    const out = new Uint8Array(totalSize);
    let pos = 0;
    [...localParts, ...centralParts, new Uint8Array(eocd)].forEach(part => {
      out.set(part, pos);
      pos += part.length;
    });
    return out;
  }

  function xmlEscape(v) {
    return String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function colLetter(idx) {
    let s = '';
    let n = idx + 1;
    while (n > 0) {
      const rem = (n - 1) % 26;
      s = String.fromCharCode(65 + rem) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  }

  function buildWorksheetXml(headers, rows) {
    const safeCell = (v) => global.AzdoSecurity ? global.AzdoSecurity.sanitizeCsvCell(v) : String(v ?? '');
    const allRows = [headers, ...rows];
    const rowsXml = allRows.map((row, rIdx) => {
      const cellsXml = row.map((val, cIdx) => {
        const ref = `${colLetter(cIdx)}${rIdx + 1}`;
        if (typeof val === 'number' && Number.isFinite(val)) {
          return `<c r="${ref}"><v>${val}</v></c>`;
        }
        return `<c r="${ref}" t="inlineStr"><is><t>${xmlEscape(safeCell(val))}</t></is></c>`;
      }).join('');
      return `<row r="${rIdx + 1}">${cellsXml}</row>`;
    }).join('');
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowsXml}</sheetData></worksheet>`;
  }

  function createXlsxBlob(sheets) {
    const safeSheets = (sheets || []).map((s, idx) => ({
      name: String(s.name || `Sheet${idx + 1}`).replace(/[\\/?*[\]:]/g, '').slice(0, 31) || `Sheet${idx + 1}`,
      headers: s.headers || [],
      rows: s.rows || []
    }));

    const files = [
      {
        name: '[Content_Types].xml',
        content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${safeSheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`
      },
      {
        name: '_rels/.rels',
        content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`
      },
      {
        name: 'xl/workbook.xml',
        content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${safeSheets.map((s, i) => `<sheet name="${xmlEscape(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`
      },
      {
        name: 'xl/_rels/workbook.xml.rels',
        content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${safeSheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`
      }
    ];

    safeSheets.forEach((s, i) => {
      files.push({
        name: `xl/worksheets/sheet${i + 1}.xml`,
        content: buildWorksheetXml(s.headers, s.rows)
      });
    });

    const zipBytes = buildStoreZip(files);
    return new Blob([zipBytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  function downloadXlsx(sheets, filename) {
    const blob = createXlsxBlob(sheets);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(a.href);
    }, 100);
    return blob;
  }

  global.AzdoExport = {
    createXlsxBlob,
    downloadXlsx,
    buildStoreZip
  };

  const METHODOLOGIES = {
    deploymentFrequency: {
      title: 'Deployment Frequency',
      formula: 'Successful Deployments / Reporting Period Days',
      source: 'Release Management Deployments & YAML Environment Deployment Records'
    },
    leadTime: {
      title: 'Lead Time for Changes',
      formula: 'Median elapsed hours from linked build/commit timestamp to successful deployment completion',
      source: 'Git Commits / Builds + Release & YAML Deployment Records'
    },
    changeFailureRate: {
      title: 'Change Failure Rate (CFR)',
      formula: '(Failed Deployments / (Succeeded + Failed Deployments)) * 100',
      source: 'Release Management Deployments & YAML Environment Deployment Records'
    },
    mttr: {
      title: 'Mean Time to Recovery (MTTR)',
      formula: 'Average hours from a failed deployment in an environment to the next successful deployment in the same environment',
      source: 'Chronological Deployment Outcomes per Environment'
    },
    pipelineSuccessRate: {
      title: 'Pipeline Success Rate',
      formula: '(Succeeded + PartiallySucceeded Builds / Evaluated Builds) * 100',
      source: 'Azure Pipelines Build Runs'
    },
    buildDurationTrend: {
      title: 'Build Duration Trend',
      formula: 'Daily average (finishTime - startTime) in minutes for completed builds',
      source: 'Azure Pipelines Build Runs'
    },
    workItemCompletionTrend: {
      title: 'Work Item Completion Trend',
      formula: 'Daily count of work items reaching Closed / Done / Resolved state by ClosedDate or ChangedDate',
      source: 'Azure Boards WIQL & Work Items Batch API'
    },
    branchPolicyCompliance: {
      title: 'Branch Policy Compliance',
      formula: '(Repositories with >= 1 active blocking policy on defaultBranch / Total Active Repositories) * 100',
      source: 'Git Repositories + Branch Policy Configurations'
    },
    serviceConnectionPosture: {
      title: 'Service Connection Security Posture',
      formula: '(Ready, Non-Expired, Restricted/OIDC Endpoints / Total Endpoints) * 100',
      source: 'Service Endpoints + Pipeline Endpoint Permissions'
    },
    projectHealth: {
      title: 'Project Health Indicator',
      formula: 'Mean of available normalized dimension scores (Pipeline Pass Rate, Branch Policy Compliance, Service Connection Posture, Inverse CFR)',
      source: 'Composite across authentic available dimensions only'
    }
  };

  function median(nums) {
    if (!nums || !nums.length) return null;
    const sorted = [...nums].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  function formatHours(h) {
    if (h === null || h === undefined || !Number.isFinite(h)) return '—';
    if (h < 1) return `${Math.round(h * 60)}m`;
    if (h < 48) return `${Math.round(h * 10) / 10}h`;
    return `${Math.round((h / 24) * 10) / 10}d`;
  }

  global.ExecutiveModule = {
    METHODOLOGIES,
    lastReport: null,
    durationChart: null,
    wiTrendChart: null,
    currentScope: 'project',
    currentDays: 30,
    freshnessTimer: null,

    escapeHtml(str) {
      return global.AzdoSecurity ? global.AzdoSecurity.escapeHtml(str) : String(str ?? '');
    },

    computeProjectMetrics({
      project,
      builds = [],
      deployments = [],
      yamlEnvRecords = [],
      repos = [],
      policyConfigs = [],
      endpoints = [],
      endpointPermissions = {},
      workItems = [],
      commitTimestampsBySha = {},
      periodDays = 30,
      startDate = null,
      endDate = null
    }) {
      const endMs = endDate ? new Date(endDate).getTime() : Date.now();
      const startMs = startDate ? new Date(startDate).getTime() : (endMs - periodDays * 24 * 60 * 60 * 1000);
      const effectiveDays = Math.max(1, Math.round((endMs - startMs) / (24 * 60 * 60 * 1000)));

      // 1. Unified authentic deployment events (Classic Release Deployments + YAML Env Deployment Records)
      const unifiedDeployments = [];
      (deployments || []).forEach(d => {
        const dt = new Date(d.completedOn || d.queuedOn);
        if (isNaN(dt.getTime()) || dt.getTime() < startMs || dt.getTime() > endMs) return;
        const ds = String(d.deploymentStatus || d.status || '').toLowerCase();
        const op = String(d.operationStatus || '').toLowerCase();
        let outcome = 'other';
        if (d.deploymentStatus === 4 || d.deploymentStatus === 8 || ds.includes('succeed') || ds.includes('success') || ds.includes('partially') || op.includes('phasesucceeded')) {
          outcome = 'succeeded';
        } else if (d.deploymentStatus === 16 || ds.includes('fail') || ds.includes('reject') || op.includes('phasefailed')) {
          outcome = 'failed';
        }
        if (outcome === 'succeeded' || outcome === 'failed') {
          const buildArt = (d.release?.artifacts || []).find(a => a.definitionReference?.version?.id || a.definitionReference?.sourceVersion?.id);
          const linkedBuildId = buildArt?.definitionReference?.version?.id || null;
          const commitSha = buildArt?.definitionReference?.sourceVersion?.id || null;
          unifiedDeployments.push({
            envKey: `rel:${d.releaseEnvironment?.name || d.releaseEnvironment?.id || 'env'}`,
            envName: d.releaseEnvironment?.name || 'Release Env',
            outcome,
            completedAt: dt.getTime(),
            startedAt: d.startedOn ? new Date(d.startedOn).getTime() : (d.queuedOn ? new Date(d.queuedOn).getTime() : null),
            linkedBuildId,
            commitSha
          });
        }
      });

      (yamlEnvRecords || []).forEach(r => {
        const dt = new Date(r.finishTime || r.startTime);
        if (isNaN(dt.getTime()) || dt.getTime() < startMs || dt.getTime() > endMs) return;
        const res = String(r.result || '').toLowerCase();
        let outcome = 'other';
        if (res.includes('succeed') || res.includes('success')) outcome = 'succeeded';
        else if (res.includes('fail') || res.includes('abandon')) outcome = 'failed';
        if (outcome === 'succeeded' || outcome === 'failed') {
          unifiedDeployments.push({
            envKey: `yaml:${r.envId || r.envName}`,
            envName: r.envName || `Env #${r.envId}`,
            outcome,
            completedAt: dt.getTime(),
            startedAt: r.startTime ? new Date(r.startTime).getTime() : null,
            linkedBuildId: r.ownerId ? String(r.ownerId) : null,
            commitSha: r.commitSha || null
          });
        }
      });

      const succDeploys = unifiedDeployments.filter(d => d.outcome === 'succeeded');
      const failDeploys = unifiedDeployments.filter(d => d.outcome === 'failed');
      const totalEvalDeploys = succDeploys.length + failDeploys.length;

      const deployFreqPerDay = totalEvalDeploys > 0
        ? Math.round((succDeploys.length / effectiveDays) * 100) / 100
        : null;

      const cfrPct = totalEvalDeploys > 0
        ? Math.round((failDeploys.length / totalEvalDeploys) * 1000) / 10
        : null;

      // 2. Lead time for changes (authentic commit timestamp or build queueTime -> deployment completedAt)
      const buildsById = new Map();
      (builds || []).forEach(b => buildsById.set(String(b.id), b));
      const leadTimeHours = [];
      succDeploys.forEach(dep => {
        let originMs = null;
        if (dep.commitSha && commitTimestampsBySha[dep.commitSha]) {
          originMs = new Date(commitTimestampsBySha[dep.commitSha]).getTime();
        } else if (dep.linkedBuildId && buildsById.has(String(dep.linkedBuildId))) {
          const b = buildsById.get(String(dep.linkedBuildId));
          const bOrigin = (b.sourceVersion && commitTimestampsBySha[b.sourceVersion]) || b.queueTime || b.startTime;
          if (bOrigin) originMs = new Date(bOrigin).getTime();
        } else if (dep.startedAt) {
          originMs = dep.startedAt;
        }
        if (originMs && Number.isFinite(originMs) && dep.completedAt >= originMs) {
          leadTimeHours.push((dep.completedAt - originMs) / (1000 * 60 * 60));
        }
      });
      const medianLeadTimeHours = leadTimeHours.length > 0 ? Math.round(median(leadTimeHours) * 10) / 10 : null;

      // 3. MTTR (failed deployment -> next successful deployment in same environment)
      const byEnv = new Map();
      unifiedDeployments.slice().sort((a, b) => a.completedAt - b.completedAt).forEach(d => {
        if (!byEnv.has(d.envKey)) byEnv.set(d.envKey, []);
        byEnv.get(d.envKey).push(d);
      });
      const recoveryHours = [];
      byEnv.forEach(events => {
        let openFailureAt = null;
        events.forEach(ev => {
          if (ev.outcome === 'failed' && openFailureAt === null) {
            openFailureAt = ev.completedAt;
          } else if (ev.outcome === 'succeeded' && openFailureAt !== null && ev.completedAt >= openFailureAt) {
            recoveryHours.push((ev.completedAt - openFailureAt) / (1000 * 60 * 60));
            openFailureAt = null;
          }
        });
      });
      const mttrHours = recoveryHours.length > 0
        ? Math.round((recoveryHours.reduce((a, b) => a + b, 0) / recoveryHours.length) * 10) / 10
        : null;

      // 4. Pipeline Success Rate & Build Duration Trends
      const rangeBuilds = (builds || []).filter(b => {
        const dt = new Date(b.finishTime || b.startTime || b.queueTime);
        return !isNaN(dt.getTime()) && dt.getTime() >= startMs && dt.getTime() <= endMs;
      });
      let buildsSucc = 0, buildsFail = 0;
      const durationByDay = new Map();
      const durationSamples = [];

      rangeBuilds.forEach(b => {
        const res = String(b.result || '').toLowerCase();
        if (res === 'succeeded' || res === 'partiallysucceeded') buildsSucc++;
        else if (res === 'failed') buildsFail++;
        if (b.startTime && b.finishTime) {
          const s = new Date(b.startTime).getTime();
          const f = new Date(b.finishTime).getTime();
          if (!isNaN(s) && !isNaN(f) && f >= s) {
            const mins = (f - s) / (1000 * 60);
            durationSamples.push(mins);
            const dayKey = new Date(f).toISOString().slice(0, 10);
            if (!durationByDay.has(dayKey)) durationByDay.set(dayKey, []);
            durationByDay.get(dayKey).push(mins);
          }
        }
      });
      const evalBuilds = buildsSucc + buildsFail;
      const pipelineSuccessRatePct = evalBuilds > 0 ? Math.round((buildsSucc / evalBuilds) * 1000) / 10 : null;
      const avgBuildDurationMin = durationSamples.length > 0
        ? Math.round((durationSamples.reduce((a, b) => a + b, 0) / durationSamples.length) * 10) / 10
        : null;

      // 5. Work Item Completion Trend
      const completedByDay = new Map();
      let completedWiCount = 0;
      (workItems || []).forEach(w => {
        const f = w.fields || {};
        const state = String(f['System.State'] || '').toLowerCase();
        if (state === 'closed' || state === 'done' || state === 'resolved' || state === 'completed') {
          const dt = new Date(f['Microsoft.VSTS.Common.ClosedDate'] || f['System.ChangedDate']);
          if (!isNaN(dt.getTime()) && dt.getTime() >= startMs && dt.getTime() <= endMs) {
            completedWiCount++;
            const dayKey = dt.toISOString().slice(0, 10);
            completedByDay.set(dayKey, (completedByDay.get(dayKey) || 0) + 1);
          }
        }
      });

      // 6. Branch Policy Compliance
      const activeRepos = (repos || []).filter(r => !r.isDisabled);
      let compliantRepos = 0;
      if (activeRepos.length > 0 && global.RepoModule) {
        activeRepos.forEach(r => {
          const defB = (r.defaultBranch || 'refs/heads/main').replace(/^refs\/heads\//, '');
          const matched = global.RepoModule.getMatchingPoliciesForBranch(r.id, defB, policyConfigs || [], r.defaultBranch || 'refs/heads/main');
          if (matched.some(p => p.isEnabled !== false && p.isBlocking)) {
            compliantRepos++;
          }
        });
      }
      const policyCompliancePct = activeRepos.length > 0
        ? Math.round((compliantRepos / activeRepos.length) * 1000) / 10
        : null;

      // 7. Service Connection Security Posture
      let secureEndpoints = 0;
      let riskyEndpoints = 0;
      (endpoints || []).forEach(e => {
        const scheme = String(e.authorization?.scheme || '').toLowerCase();
        const dataMap = e.data || {};
        const params = e.authorization?.parameters || {};
        const rawExp = dataMap.spnKeyExpirationDate || dataMap.expirationDate || params.expirationDate || null;
        const isExpired = rawExp ? (new Date(rawExp).getTime() < Date.now()) : false;
        const perm = endpointPermissions[e.id];
        const allowAll = perm ? !!perm.allPipelines?.authorized : false;
        const isReady = e.isReady !== false && !e.isDisabled;
        const weakScheme = scheme.includes('usernamepassword') || scheme.includes('basic');

        if (isReady && !isExpired && !allowAll && !weakScheme) {
          secureEndpoints++;
        } else {
          riskyEndpoints++;
        }
      });
      const scPosturePct = (endpoints || []).length > 0
        ? Math.round((secureEndpoints / endpoints.length) * 1000) / 10
        : null;

      // 8. Composite Project Health Indicator (across available dimensions only)
      const healthDims = [];
      if (pipelineSuccessRatePct !== null) healthDims.push(pipelineSuccessRatePct);
      if (policyCompliancePct !== null) healthDims.push(policyCompliancePct);
      if (scPosturePct !== null) healthDims.push(scPosturePct);
      if (cfrPct !== null) healthDims.push(Math.max(0, 100 - cfrPct));
      const healthScore = healthDims.length > 0
        ? Math.round((healthDims.reduce((a, b) => a + b, 0) / healthDims.length) * 10) / 10
        : null;

      return {
        project,
        periodDays: effectiveDays,
        startDate: new Date(startMs).toISOString(),
        endDate: new Date(endMs).toISOString(),
        deploymentsCount: totalEvalDeploys,
        succeededDeployments: succDeploys.length,
        failedDeployments: failDeploys.length,
        deployFreqPerDay,
        medianLeadTimeHours,
        cfrPct,
        mttrHours,
        buildsCount: rangeBuilds.length,
        evalBuildsCount: evalBuilds,
        pipelineSuccessRatePct,
        avgBuildDurationMin,
        durationByDay,
        completedWiCount,
        completedByDay,
        totalRepos: activeRepos.length,
        compliantRepos,
        policyCompliancePct,
        totalEndpoints: (endpoints || []).length,
        secureEndpoints,
        riskyEndpoints,
        scPosturePct,
        healthScore,
        healthDimensionsCount: healthDims.length
      };
    },

    aggregateOrganizationMetrics(projectMetricsList) {
      const list = projectMetricsList || [];
      if (list.length === 0) return null;
      const sum = (fn) => list.reduce((a, p) => a + (fn(p) || 0), 0);
      const validAvg = (fn) => {
        const vals = list.map(fn).filter(v => v !== null && v !== undefined && Number.isFinite(v));
        return vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10 : null;
      };

      const totalDeploys = sum(p => p.deploymentsCount);
      const succDeploys = sum(p => p.succeededDeployments);
      const failDeploys = sum(p => p.failedDeployments);
      const periodDays = list[0].periodDays || 30;
      const totalRepos = sum(p => p.totalRepos);
      const compliantRepos = sum(p => p.compliantRepos);
      const totalEndpoints = sum(p => p.totalEndpoints);
      const secureEndpoints = sum(p => p.secureEndpoints);

      const durationByDay = new Map();
      const completedByDay = new Map();
      list.forEach(p => {
        p.durationByDay?.forEach((arr, day) => {
          if (!durationByDay.has(day)) durationByDay.set(day, []);
          durationByDay.get(day).push(...arr);
        });
        p.completedByDay?.forEach((cnt, day) => {
          completedByDay.set(day, (completedByDay.get(day) || 0) + cnt);
        });
      });

      return {
        project: `Organization (${list.length} Projects)`,
        periodDays,
        deploymentsCount: totalDeploys,
        succeededDeployments: succDeploys,
        failedDeployments: failDeploys,
        deployFreqPerDay: totalDeploys > 0 ? Math.round((succDeploys / periodDays) * 100) / 100 : null,
        medianLeadTimeHours: validAvg(p => p.medianLeadTimeHours),
        cfrPct: totalDeploys > 0 ? Math.round((failDeploys / totalDeploys) * 1000) / 10 : null,
        mttrHours: validAvg(p => p.mttrHours),
        buildsCount: sum(p => p.buildsCount),
        pipelineSuccessRatePct: validAvg(p => p.pipelineSuccessRatePct),
        avgBuildDurationMin: validAvg(p => p.avgBuildDurationMin),
        durationByDay,
        completedWiCount: sum(p => p.completedWiCount),
        completedByDay,
        totalRepos,
        compliantRepos,
        policyCompliancePct: totalRepos > 0 ? Math.round((compliantRepos / totalRepos) * 1000) / 10 : null,
        totalEndpoints,
        secureEndpoints,
        riskyEndpoints: sum(p => p.riskyEndpoints),
        scPosturePct: totalEndpoints > 0 ? Math.round((secureEndpoints / totalEndpoints) * 1000) / 10 : null,
        healthScore: validAvg(p => p.healthScore)
      };
    },

    async fetchSingleProjectRaw(org, project, auth) {
      const safeFetch = async (url) => {
        try {
          return await global.HubApp.fetchAdoAbsolute(url, auth);
        } catch (_) {
          return null;
        }
      };

      const encOrg = encodeURIComponent(org);
      const encProj = encodeURIComponent(project);

      const [buildsRes, relDepRes, envRes, reposRes, polRes, epRes, wiqlRes] = await Promise.all([
        safeFetch(`https://dev.azure.com/${encOrg}/${encProj}/_apis/build/builds?queryOrder=queueTimeDescending&$top=150&api-version=6.0`),
        safeFetch(`https://vsrm.dev.azure.com/${encOrg}/${encProj}/_apis/release/deployments?$top=150&api-version=7.1-preview.1`),
        safeFetch(`https://dev.azure.com/${encOrg}/${encProj}/_apis/distributedtask/environments?api-version=7.1-preview.1`),
        safeFetch(`https://dev.azure.com/${encOrg}/${encProj}/_apis/git/repositories?api-version=7.1-preview.1`),
        safeFetch(`https://dev.azure.com/${encOrg}/${encProj}/_apis/policy/configurations?$top=500&api-version=6.0`),
        safeFetch(`https://dev.azure.com/${encOrg}/${encProj}/_apis/serviceendpoint/endpoints?includeFailed=true&includeDetails=true&api-version=7.1-preview.4`),
        (async () => {
          try {
            const res = await fetch(`https://dev.azure.com/${encOrg}/${encProj}/_apis/wit/wiql?$top=200&api-version=6.0`, {
              method: 'POST',
              headers: { 'Authorization': auth, 'Accept': 'application/json', 'Content-Type': 'application/json' },
              body: JSON.stringify({ query: `SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project ORDER BY [System.ChangedDate] DESC` })
            });
            return res.ok ? await res.json() : null;
          } catch (_) { return null; }
        })()
      ]);

      const yamlEnvRecords = [];
      const envs = (envRes?.value || []).slice(0, 10);
      await Promise.all(envs.map(async (envItem) => {
        const recRes = await safeFetch(`https://dev.azure.com/${encOrg}/${encProj}/_apis/distributedtask/environments/${encodeURIComponent(envItem.id)}/environmentdeploymentrecords?top=40&api-version=7.1-preview.1`);
        (recRes?.value || []).forEach(r => {
          yamlEnvRecords.push({
            envId: envItem.id,
            envName: envItem.name,
            result: r.result,
            startTime: r.startTime,
            finishTime: r.finishTime,
            ownerId: r.owner?.id
          });
        });
      }));

      const endpoints = epRes?.value || [];
      const endpointPermissions = {};
      await Promise.all(endpoints.slice(0, 12).map(async (ep) => {
        if (!ep.id) return;
        const pRes = await safeFetch(`https://dev.azure.com/${encOrg}/${encProj}/_apis/pipelines/pipelinePermissions/endpoint/${encodeURIComponent(ep.id)}?api-version=7.1-preview.1`);
        if (pRes) endpointPermissions[ep.id] = pRes;
      }));

      const wiIds = (wiqlRes?.workItems || []).map(w => w.id).slice(0, 100);
      let workItems = [];
      for (let i = 0; i < wiIds.length; i += 50) {
        const chunk = wiIds.slice(i, i + 50);
        const wRes = await safeFetch(`https://dev.azure.com/${encOrg}/${encProj}/_apis/wit/workitems?ids=${chunk.join(',')}&errorPolicy=omit&api-version=6.0`);
        if (wRes?.value) workItems = workItems.concat(wRes.value);
      }

      return {
        project,
        builds: buildsRes?.value || [],
        deployments: relDepRes?.value || [],
        yamlEnvRecords,
        repos: reposRes?.value || [],
        policyConfigs: polRes?.value || [],
        endpoints,
        endpointPermissions,
        workItems
      };
    },

    async fetch(org, project, scope = 'project', days = 30, customStart = null, customEnd = null) {
      const cleanOrg = global.AzdoSecurity ? global.AzdoSecurity.sanitizeOrgSlug(org) : org;
      const auth = (global.AzdoSecurity && global.AzdoSecurity.getAuthHeader()) || '';
      if (!cleanOrg || !auth) throw new Error('Authentication session is missing or expired.');

      this.currentScope = scope || 'project';
      this.currentDays = parseInt(days, 10) || 30;

      const projects = this.currentScope === 'org'
        ? (global.HubApp?.cachedProjects || []).map(p => p.name).filter(Boolean).slice(0, 10)
        : [project];

      if (!projects.length || !projects[0]) {
        throw new Error('Select a project first or connect an organization with accessible projects.');
      }

      const overlay = document.getElementById('execLoadingOverlay');
      overlay?.classList.remove('hidden');

      try {
        const perProjectMetrics = [];
        // Bounded concurrency (3 projects at a time)
        for (let i = 0; i < projects.length; i += 3) {
          const batch = projects.slice(i, i + 3);
          const rawBatch = await Promise.all(batch.map(p => this.fetchSingleProjectRaw(cleanOrg, p, auth)));
          rawBatch.forEach(raw => {
            perProjectMetrics.push(this.computeProjectMetrics({
              ...raw,
              periodDays: this.currentDays,
              startDate: customStart,
              endDate: customEnd
            }));
          });
        }

        const summary = this.currentScope === 'org'
          ? this.aggregateOrganizationMetrics(perProjectMetrics)
          : perProjectMetrics[0];

        this.lastReport = {
          generatedAt: new Date().toISOString(),
          org: cleanOrg,
          scope: this.currentScope,
          summary,
          projects: perProjectMetrics
        };

        this.renderReport(this.lastReport);
        return this.lastReport;
      } finally {
        overlay?.classList.add('hidden');
      }
    },

    reset() {
      this.lastReport = null;
      [
        'execValDeployFreq', 'execValLeadTime', 'execValCfr', 'execValMttr',
        'execValPipeSuccess', 'execValBuildDur', 'execValPolicyCompliance',
        'execValScPosture', 'execValWiCompleted', 'execValHealthScore'
      ].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.textContent = '—';
      });
      const sub = document.getElementById('execSubDeployFreq');
      if (sub) sub.textContent = 'Click Run Executive Report';
      const ts = document.getElementById('execReportTimestamp');
      if (ts) ts.textContent = 'Reported: —';
      const badge = document.getElementById('execFreshnessBadge');
      if (badge) {
        badge.textContent = 'Not Loaded';
        badge.className = 'badge badge-canceled';
      }
      if (this.durationChart) {
        this.durationChart.destroy();
        this.durationChart = null;
      }
      if (this.wiTrendChart) {
        this.wiTrendChart.destroy();
        this.wiTrendChart = null;
      }
      const tbody = document.getElementById('execProjectsTableBody');
      if (tbody) {
        tbody.innerHTML = '<tr><td colspan="8" style="text-align:center; padding:24px; color:var(--text-muted);">Select a Project / Scope and click <strong>Run Executive Report</strong> to load KPIs.</td></tr>';
      }
    },

    renderReport(report) {
      if (!report || !report.summary) return;
      const s = report.summary;

      const setTxt = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.textContent = val;
      };

      setTxt('execValDeployFreq', s.deployFreqPerDay !== null ? `${s.deployFreqPerDay}/day` : 'Unavailable');
      setTxt('execSubDeployFreq', s.deploymentsCount > 0 ? `${s.succeededDeployments} succeeded in ${s.periodDays}d` : 'No deployment records');

      setTxt('execValLeadTime', s.medianLeadTimeHours !== null ? formatHours(s.medianLeadTimeHours) : 'Insufficient Data');
      setTxt('execValCfr', s.cfrPct !== null ? `${s.cfrPct}%` : 'Insufficient Data');
      setTxt('execValMttr', s.mttrHours !== null ? formatHours(s.mttrHours) : (s.failedDeployments === 0 && s.deploymentsCount > 0 ? '0 Failures' : 'Insufficient Data'));
      setTxt('execValPipeSuccess', s.pipelineSuccessRatePct !== null ? `${s.pipelineSuccessRatePct}%` : 'Insufficient Data');
      setTxt('execValBuildDur', s.avgBuildDurationMin !== null ? `${s.avgBuildDurationMin}m` : 'Insufficient Data');
      setTxt('execValPolicyCompliance', s.policyCompliancePct !== null ? `${s.policyCompliancePct}%` : 'Unavailable');
      setTxt('execValScPosture', s.scPosturePct !== null ? `${s.scPosturePct}%` : 'Unavailable');
      setTxt('execValWiCompleted', s.completedWiCount.toLocaleString());
      setTxt('execValHealthScore', s.healthScore !== null ? `${s.healthScore}%` : 'Insufficient Data');

      // Timestamp & Data Freshness Badge
      const genDate = new Date(report.generatedAt);
      setTxt('execReportTimestamp', `Reported: ${genDate.toLocaleString()}`);
      this.updateFreshnessIndicator(genDate);

      // Render Trend Charts
      this.renderDurationTrendChart(s.durationByDay);
      this.renderWorkItemTrendChart(s.completedByDay);

      // Render Project Breakdown Table with drill-down blades
      const tbody = document.getElementById('execProjectsTableBody');
      if (tbody) {
        tbody.innerHTML = '';
        report.projects.forEach((p, idx) => {
          const tr = document.createElement('tr');
          tr.style.cursor = 'pointer';
          tr.title = 'Click to drill down into calculation breakdown & methodology';
          const healthBadge = p.healthScore === null
            ? '<span class="badge badge-canceled">Insufficient Data</span>'
            : (p.healthScore >= 80
              ? `<span class="badge badge-succeeded">${p.healthScore}% Healthy</span>`
              : (p.healthScore >= 50
                ? `<span class="badge badge-warning">${p.healthScore}% Attention</span>`
                : `<span class="badge badge-failed">${p.healthScore}% At Risk</span>`));

          tr.innerHTML = `
            <td><strong>${this.escapeHtml(p.project)}</strong></td>
            <td>${p.deployFreqPerDay !== null ? this.escapeHtml(`${p.deployFreqPerDay}/day`) : '<span class="text-muted">Unavailable</span>'}</td>
            <td>${p.medianLeadTimeHours !== null ? this.escapeHtml(formatHours(p.medianLeadTimeHours)) : '<span class="text-muted">N/A</span>'}</td>
            <td>${p.cfrPct !== null ? this.escapeHtml(`${p.cfrPct}%`) : '<span class="text-muted">N/A</span>'}</td>
            <td>${p.pipelineSuccessRatePct !== null ? this.escapeHtml(`${p.pipelineSuccessRatePct}%`) : '<span class="text-muted">N/A</span>'}</td>
            <td>${p.policyCompliancePct !== null ? this.escapeHtml(`${p.policyCompliancePct}%`) : '<span class="text-muted">N/A</span>'}</td>
            <td>${p.scPosturePct !== null ? this.escapeHtml(`${p.scPosturePct}%`) : '<span class="text-muted">N/A</span>'}</td>
            <td>${healthBadge}</td>
          `;
          tr.addEventListener('click', () => this.openProjectDrilldownBlade(idx));
          tbody.appendChild(tr);
        });
      }
    },

    updateFreshnessIndicator(generatedDate) {
      const badge = document.getElementById('execFreshnessBadge');
      if (!badge || !generatedDate) return;
      const ageMin = Math.floor((Date.now() - generatedDate.getTime()) / 60000);
      if (ageMin < 5) {
        badge.textContent = 'Fresh (Live)';
        badge.className = 'badge badge-succeeded';
      } else if (ageMin < 30) {
        badge.textContent = `Aging (${ageMin}m old)`;
        badge.className = 'badge badge-warning';
      } else {
        badge.textContent = `Stale (${ageMin}m old)`;
        badge.className = 'badge badge-failed';
      }
    },

    renderDurationTrendChart(durationByDay) {
      const canvas = document.getElementById('execDurationTrendCanvas');
      if (!canvas) return;
      if (this.durationChart) {
        this.durationChart.destroy();
        this.durationChart = null;
      }
      const entries = Array.from(durationByDay?.entries() || []).sort((a, b) => a[0].localeCompare(b[0]));
      const labels = entries.length ? entries.map(([d]) => d) : ['No Data'];
      const vals = entries.length ? entries.map(([, arr]) => Math.round((arr.reduce((x, y) => x + y, 0) / arr.length) * 10) / 10) : [0];
      const isDark = document.body.classList.contains('theme-dark');
      const textColor = isDark ? '#94a3b8' : '#64748b';
      const gridColor = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';

      this.durationChart = new Chart(canvas.getContext('2d'), {
        type: 'line',
        data: {
          labels,
          datasets: [{
            label: 'Avg Build Duration (min)',
            data: vals,
            borderColor: '#0078d4',
            backgroundColor: 'rgba(0,120,212,0.14)',
            fill: true,
            tension: 0.25
          }]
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

    renderWorkItemTrendChart(completedByDay) {
      const canvas = document.getElementById('execWiTrendCanvas');
      if (!canvas) return;
      if (this.wiTrendChart) {
        this.wiTrendChart.destroy();
        this.wiTrendChart = null;
      }
      const entries = Array.from(completedByDay?.entries() || []).sort((a, b) => a[0].localeCompare(b[0]));
      const labels = entries.length ? entries.map(([d]) => d) : ['No Data'];
      const vals = entries.length ? entries.map(([, cnt]) => cnt) : [0];
      const isDark = document.body.classList.contains('theme-dark');
      const textColor = isDark ? '#94a3b8' : '#64748b';
      const gridColor = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';

      this.wiTrendChart = new Chart(canvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels,
          datasets: [{
            label: 'Completed Work Items',
            data: vals,
            backgroundColor: 'rgba(16,124,16,0.8)',
            borderColor: '#107c10',
            borderWidth: 1,
            borderRadius: 4
          }]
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
    },

    openProjectDrilldownBlade(idx) {
      const p = this.lastReport?.projects?.[idx];
      if (!p) return;
      global.BladeController?.openBlade({
        title: `Executive KPIs: ${p.project}`,
        subtitle: `Documented DORA, CI/CD & Governance Breakdown (${p.periodDays}d)`,
        breadcrumbProject: p.project,
        breadcrumbResource: 'Executive Insights',
        rawData: p,
        renderers: {
          overview: () => `
            <div class="blade-section">
              <div class="blade-section-title">Project Executive Metrics</div>
              <div class="blade-kv-grid">
                <div class="blade-kv-item"><span class="blade-kv-label">DEPLOYMENT FREQUENCY</span><span class="blade-kv-value">${p.deployFreqPerDay !== null ? this.escapeHtml(`${p.deployFreqPerDay}/day (${p.succeededDeployments} succeeded)`) : 'Unavailable'}</span></div>
                <div class="blade-kv-item"><span class="blade-kv-label">LEAD TIME FOR CHANGES</span><span class="blade-kv-value">${p.medianLeadTimeHours !== null ? this.escapeHtml(formatHours(p.medianLeadTimeHours)) : 'Insufficient Data'}</span></div>
                <div class="blade-kv-item"><span class="blade-kv-label">CHANGE FAILURE RATE</span><span class="blade-kv-value">${p.cfrPct !== null ? this.escapeHtml(`${p.cfrPct}% (${p.failedDeployments}/${p.deploymentsCount})`) : 'Insufficient Data'}</span></div>
                <div class="blade-kv-item"><span class="blade-kv-label">MTTR</span><span class="blade-kv-value">${p.mttrHours !== null ? this.escapeHtml(formatHours(p.mttrHours)) : 'Insufficient Data'}</span></div>
                <div class="blade-kv-item"><span class="blade-kv-label">PIPELINE SUCCESS RATE</span><span class="blade-kv-value">${p.pipelineSuccessRatePct !== null ? this.escapeHtml(`${p.pipelineSuccessRatePct}% (${p.evalBuildsCount} evaluated)`) : 'Insufficient Data'}</span></div>
                <div class="blade-kv-item"><span class="blade-kv-label">AVG BUILD DURATION</span><span class="blade-kv-value">${p.avgBuildDurationMin !== null ? this.escapeHtml(`${p.avgBuildDurationMin} min`) : 'Unavailable'}</span></div>
                <div class="blade-kv-item"><span class="blade-kv-label">BRANCH POLICY COMPLIANCE</span><span class="blade-kv-value">${p.policyCompliancePct !== null ? this.escapeHtml(`${p.policyCompliancePct}% (${p.compliantRepos}/${p.totalRepos} repos)`) : 'Unavailable'}</span></div>
                <div class="blade-kv-item"><span class="blade-kv-label">SERVICE CONNECTION POSTURE</span><span class="blade-kv-value">${p.scPosturePct !== null ? this.escapeHtml(`${p.scPosturePct}% (${p.secureEndpoints}/${p.totalEndpoints} secure)`) : 'Unavailable'}</span></div>
              </div>
            </div>
            <div class="blade-section">
              <div class="blade-section-title">Documented Calculation Methodologies</div>
              <table style="font-size:12px;">
                <thead><tr><th>METRIC</th><th>FORMULA</th><th>DATA SOURCE</th></tr></thead>
                <tbody>
                  ${Object.values(METHODOLOGIES).map(m => `
                    <tr>
                      <td><strong>${this.escapeHtml(m.title)}</strong></td>
                      <td>${this.escapeHtml(m.formula)}</td>
                      <td>${this.escapeHtml(m.source)}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          `
        }
      });
    },

    exportExecutiveExcel() {
      if (!this.lastReport?.projects?.length) {
        global.HubApp?.setStatus('Run Executive Insights first before exporting Excel.', 'warning');
        return;
      }
      const headers = [
        'Project', 'Period Days', 'Deploy Freq (/day)', 'Median Lead Time (hrs)', 'Change Failure Rate (%)',
        'MTTR (hrs)', 'Pipeline Success (%)', 'Avg Build Duration (min)', 'Completed Work Items',
        'Branch Policy Compliance (%)', 'Service Connection Posture (%)', 'Project Health Score (%)', 'Reported At'
      ];
      const rows = this.lastReport.projects.map(p => [
        p.project, p.periodDays, p.deployFreqPerDay ?? 'Unavailable', p.medianLeadTimeHours ?? 'Insufficient Data',
        p.cfrPct ?? 'Insufficient Data', p.mttrHours ?? 'Insufficient Data', p.pipelineSuccessRatePct ?? 'Insufficient Data',
        p.avgBuildDurationMin ?? 'Unavailable', p.completedWiCount, p.policyCompliancePct ?? 'Unavailable',
        p.scPosturePct ?? 'Unavailable', p.healthScore ?? 'Insufficient Data', this.lastReport.generatedAt
      ]);
      const methodHeaders = ['Metric', 'Formula', 'Official Azure DevOps API Source'];
      const methodRows = Object.values(METHODOLOGIES).map(m => [m.title, m.formula, m.source]);

      const filename = `AzureDevOps_ExecutiveInsights_${this.lastReport.org}_${new Date().toISOString().slice(0, 10)}.xlsx`;
      downloadXlsx([
        { name: 'Executive KPIs', headers, rows },
        { name: 'Methodologies', headers: methodHeaders, rows: methodRows }
      ], filename);
      global.HubApp?.setStatus(`Exported Executive Insights workbook to ${filename}`, 'success');
    }
  };
})(window);
