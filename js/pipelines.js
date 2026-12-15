// Azure DevOps Intelligence Hub - Pipelines & Release Management Module
window.PipelineModule = {
  runs: [],
  allProcessedRuns: [],
  filteredRuns: [],
  index: 0,
  pageSize: 25,
  currentProject: '',
  currentOrg: '',
  currentPat: '',
  searchTerm: '',
  deploymentFilter: 'all',
  eventsBound: false,

  formatDuration(start, finish) {
    if (!start || !finish) return '—';
    const s = new Date(start);
    const f = new Date(finish);
    if (isNaN(s.getTime()) || isNaN(f.getTime())) return '—';
    const diffSec = Math.max(0, Math.floor((f - s) / 1000));
    const m = Math.floor(diffSec / 60);
    const sec = diffSec % 60;
    if (m === 0) return `${sec}s`;
    return `${m}m ${sec}s`;
  },

  normalizeReleaseEnvStatus(env, releaseId, allDeployments) {
    const rawStatus = env.status;
    const statusStr = String(rawStatus || '').toLowerCase();
    const deploySteps = env.deploySteps || [];
    const lastStep = deploySteps.length > 0 ? deploySteps[deploySteps.length - 1] : null;

    // Evaluate latest deploy step first so an earlier succeeded attempt never masks a newer failure/cancellation
    // Release EnvironmentStatus: 0=Undefined, 1=NotStarted, 2=InProgress, 4=Succeeded, 8=Canceled, 16=Rejected, 32=PartiallySucceeded, 64=Scheduled
    // Release DeploymentStatus:  0=Undefined, 1=NotDeployed, 2=InProgress, 4=Succeeded, 8=PartiallySucceeded, 16=Failed
    if (rawStatus === 16 || statusStr === '16' || statusStr.includes('fail') || statusStr.includes('reject')) {
      return 'failed';
    }
    if (rawStatus === 2 || statusStr === '2' || statusStr.includes('progress') || statusStr.includes('queued') || statusStr === '64' || rawStatus === 64 || statusStr.includes('scheduled')) {
      return 'inProgress';
    }
    if (rawStatus === 8 || statusStr === '8' || statusStr.includes('cancel') || statusStr.includes('skip')) {
      return 'canceled';
    }
    if (rawStatus === 4 || rawStatus === 32 || rawStatus === 128 || statusStr === '4' || statusStr === '32' || statusStr === '128' ||
      statusStr.includes('succeed') || statusStr.includes('success') || statusStr.includes('completed') || statusStr.includes('partially')) {
      return 'succeeded';
    }

    if (lastStep) {
      const sStatus = String(lastStep.status || '').toLowerCase();
      const dStatus = String(lastStep.deploymentStatus || '').toLowerCase();
      const oStatus = String(lastStep.operationStatus || '').toLowerCase();
      if (lastStep.status === 16 || lastStep.deploymentStatus === 16 || sStatus.includes('fail') || sStatus.includes('reject') || dStatus.includes('fail') || oStatus.includes('phasefailed')) {
        return 'failed';
      }
      if (lastStep.status === 2 || lastStep.deploymentStatus === 2 || sStatus.includes('progress') || sStatus.includes('queued') || dStatus.includes('progress') || oStatus.includes('phaseinprogress')) {
        return 'inProgress';
      }
      if (lastStep.status === 8 || sStatus.includes('cancel')) {
        return 'canceled';
      }
      if (lastStep.status === 4 || lastStep.status === 32 || lastStep.deploymentStatus === 4 || lastStep.deploymentStatus === 8 ||
        sStatus.includes('succeed') || sStatus.includes('success') || sStatus.includes('partially') || dStatus.includes('succeed') || dStatus.includes('success') || dStatus.includes('partially') || oStatus.includes('phasesucceeded')) {
        return 'succeeded';
      }
    }

    const matchingDep = (allDeployments || []).find(d => {
      return (
        String(d.release?.id) === String(releaseId) &&
        (String(d.releaseEnvironment?.id) === String(env.id) ||
         (d.releaseEnvironment?.name || '').toLowerCase() === (env.name || '').toLowerCase())
      );
    });
    if (matchingDep) {
      const depStatus = String(matchingDep.deploymentStatus || matchingDep.status || '').toLowerCase();
      const opStatus = String(matchingDep.operationStatus || '').toLowerCase();
      if (matchingDep.deploymentStatus === 16 || depStatus.includes('fail') || depStatus.includes('reject') || opStatus.includes('phasefailed')) return 'failed';
      if (matchingDep.deploymentStatus === 2 || depStatus.includes('inprog') || depStatus.includes('queued') || opStatus.includes('phaseinprogress')) return 'inProgress';
      if (depStatus.includes('cancel')) return 'canceled';
      if (matchingDep.deploymentStatus === 4 || matchingDep.deploymentStatus === 8 || depStatus.includes('succeed') || depStatus.includes('success') || depStatus.includes('partially') || opStatus.includes('phasesucceeded')) return 'succeeded';
    }
    return 'notStarted';
  },

  matchBranchToEnvType(branchName) {
    if (!branchName) return null;
    const b = branchName.toLowerCase().replace(/^refs\/heads\//, '').trim();
    if (b.includes('preprod') || b.includes('pre-prod') || b.includes('pre_prod') || b.includes('staging')) return 'preprod';
    if (b === 'uat' || b.includes('/uat') || b.includes('-uat') || b.includes('_uat') || b.includes('uat/')) return 'uat';
    if (b === 'qa' || b.includes('/qa') || b.includes('-qa') || b.includes('_qa') || b.includes('qa/') || b.includes('test')) return 'qa';
    if (b === 'dev' || b.includes('dev') || b.includes('develop') || b.includes('feature')) return 'dev';
    if (b === 'main' || b === 'master' || b.includes('prod') || b.includes('release')) return 'prod';
    return null;
  },

  matchStageToEnvType(stageName) {
    if (!stageName) return null;
    const s = stageName.toLowerCase().trim();
    if (s.includes('preprod') || s.includes('pre-prod') || s.includes('pre prod') || s.includes('staging')) return 'preprod';
    if (s.includes('uat')) return 'uat';
    if (s.includes('qa') || s.includes('test')) return 'qa';
    if (s.includes('dev') || s.includes('develop')) return 'dev';
    if (s.includes('prod') || s.includes('production')) return 'prod';
    return null;
  },

  initEvents() {
    if (this.eventsBound) return;
    this.eventsBound = true;

    document.getElementById('pipelineSearchInput')?.addEventListener('input', (e) => {
      this.searchTerm = (e.target.value || '').trim().toLowerCase();
      this.filterAndRender();
    });

    document.getElementById('pipelineDeploymentFilter')?.addEventListener('change', (e) => {
      this.deploymentFilter = e.target.value || 'all';
      this.filterAndRender();
    });

    document.getElementById('pipelineRunsTop')?.addEventListener('change', () => {
      // Keeps selected value ready for Fetch Runs execution
    });
  },

  refreshCurrent() {
    const org = window.HubApp.getOrg();
    const project = document.getElementById('projectSelect')?.value || '';
    const topRuns = document.getElementById('pipelineRunsTop')?.value || 50;
    const filter = document.getElementById('pipelineDeploymentFilter')?.value || 'all';
    const auth = (window.AzdoSecurity && window.AzdoSecurity.getAuthHeader()) || '';
    if (org && project && auth) {
      this.fetch(org, project, '', topRuns, filter);
    }
  },

  syncProjectDropdowns(project) {
    const el = document.getElementById('pipelineProjectSelect');
    const topSelect = document.getElementById('projectSelect');
    if (el && topSelect) {
      el.innerHTML = topSelect.innerHTML;
      el.value = project;
    }
  },

  escapeHtml(str) {
    return window.AzdoSecurity ? window.AzdoSecurity.escapeHtml(str) : String(str ?? '');
  },

  sanitizeUrl(url, fallback = '#') {
    return window.AzdoSecurity ? window.AzdoSecurity.sanitizeUrl(url, fallback) : (url || fallback);
  },

  async fetch(org, project, pat, topRuns, deploymentFilter) {
    const cleanOrg = window.AzdoSecurity ? window.AzdoSecurity.sanitizeOrgSlug(org) : org;
    this.currentOrg = cleanOrg;
    this.currentProject = project;
    const auth = (window.AzdoSecurity && window.AzdoSecurity.getAuthHeader()) || (pat && pat !== '[SESSION]' ? ('Basic ' + btoa(':' + pat)) : '');
    if (!cleanOrg || !auth) throw new Error('Authentication session is missing or expired.');
    const topLimit = parseInt(topRuns, 10) || 50;
    this.pageSize = 25;
    const deployFilter = (deploymentFilter || 'all').toLowerCase();
    let allBuilds = [];
    let allReleases = [];
    let allDeployments = [];
    let yamlEnvRecordsByBuildId = {};
    const releaseDetailCache = {};

    window.HubApp.setStatus(`Fetching builds and matching release pipelines for "${project}"...`, 'info');

    // Helper: Fetch Full Detailed Release with Environment Deployment States
    const getFullRelease = async (releaseId) => {
      if (!releaseId) return null;
      if (releaseDetailCache[releaseId]) return releaseDetailCache[releaseId];

      try {
        const resUrl = `https://vsrm.dev.azure.com/${encodeURIComponent(cleanOrg)}/${encodeURIComponent(project)}/_apis/release/releases/${encodeURIComponent(releaseId)}?api-version=7.1-preview.8`;
        const res = await fetch(resUrl, { headers: { 'Authorization': auth, 'Accept': 'application/json' } });
        if (res.ok) {
          const data = await res.json();
          releaseDetailCache[releaseId] = data;
          return data;
        }
      } catch (err) {
        console.warn(`Could not fetch details for release ${releaseId}:`, err);
      }
      return null;
    };

    // 1. Fetch Build Runs
    try {
      const buildsUrl = `${encodeURIComponent(project)}/_apis/build/builds?queryOrder=queueTimeDescending&$top=${topLimit}&api-version=6.0`;
      const data = await window.HubApp.fetchAdo(org, buildsUrl, auth);
      allBuilds = data.value || [];
    } catch (err) {
      console.warn('Standard build query fallback, trying preview endpoint:', err);
      try {
        const fallbackUrl = `${encodeURIComponent(project)}/_apis/build/builds?$top=${topLimit}&api-version=7.0`;
        const fbData = await window.HubApp.fetchAdo(org, fallbackUrl, auth);
        allBuilds = fbData.value || [];
      } catch (fbErr) {
        console.error('Failed to fetch build runs:', fbErr);
      }
    }

    // Fallback: If no direct builds returned, query pipeline definitions
    if (allBuilds.length === 0) {
      try {
        const defsUrl = `${encodeURIComponent(project)}/_apis/build/definitions?includeLatestBuilds=true&api-version=6.0&$top=100`;
        const defsData = await window.HubApp.fetchAdo(org, defsUrl, auth);
        const definitions = defsData.value || [];

        definitions.forEach(d => {
          if (d.latestBuild) {
            allBuilds.push(d.latestBuild);
          } else if (d.latestCompletedBuild) {
            allBuilds.push(d.latestCompletedBuild);
          }
        });
      } catch (defErr) {
        console.warn('Pipeline definitions query notice:', defErr);
      }
    }

    // 2. Concurrently fetch Release Management Deployments & Releases
    const fetchReleasesPromise = async () => {
      try {
        const releasesUrl = `https://vsrm.dev.azure.com/${encodeURIComponent(cleanOrg)}/${encodeURIComponent(project)}/_apis/release/releases?api-version=7.1-preview.8&$top=100&$expand=environments,artifacts`;
        const res = await fetch(releasesUrl, { headers: { 'Authorization': auth, 'Accept': 'application/json' } });
        if (res.ok) {
          const rData = await res.json();
          allReleases = rData.value || [];
          // Sort releases descending by ID so latest release is checked first
          allReleases.sort((a, b) => (b.id || 0) - (a.id || 0));
        }
      } catch (relErr) {
        console.warn('Release query notice (vsrm host):', relErr);
      }

      try {
        const deployUrl = `https://vsrm.dev.azure.com/${encodeURIComponent(cleanOrg)}/${encodeURIComponent(project)}/_apis/release/deployments?api-version=7.1-preview.1&$top=200`;
        const dRes = await fetch(deployUrl, { headers: { 'Authorization': auth, 'Accept': 'application/json' } });
        if (dRes.ok) {
          const dData = await dRes.json();
          allDeployments = dData.value || [];
        }
      } catch (dErr) {
        console.warn('Deployments query notice:', dErr);
      }

      // Query official YAML Environment Deployment Records to verify real YAML deployments
      try {
        const envData = await window.HubApp.fetchAdo(cleanOrg, `${encodeURIComponent(project)}/_apis/distributedtask/environments?api-version=7.1-preview.1`, auth);
        const projectEnvs = (envData?.value || []).slice(0, 15);
        await Promise.all(projectEnvs.map(async (envItem) => {
          try {
            const recData = await window.HubApp.fetchAdo(
              cleanOrg,
              `${encodeURIComponent(project)}/_apis/distributedtask/environments/${encodeURIComponent(envItem.id)}/environmentdeploymentrecords?top=50&api-version=7.1-preview.1`,
              auth
            );
            (recData?.value || []).forEach(rec => {
              const ownerId = String(rec.owner?.id || '');
              if (!ownerId) return;
              if (!yamlEnvRecordsByBuildId[ownerId]) yamlEnvRecordsByBuildId[ownerId] = [];
              yamlEnvRecordsByBuildId[ownerId].push({
                envId: envItem.id,
                envName: envItem.name || `Env #${envItem.id}`,
                result: String(rec.result || '').toLowerCase(),
                finishTime: rec.finishTime || rec.startTime || null,
                planId: rec.planId || '',
                stageName: rec.stageName || ''
              });
            });
          } catch (_) { }
        }));
      } catch (envErr) {
        console.warn('YAML environment deployment records query notice:', envErr);
      }
    };

    await fetchReleasesPromise();

    // 3. Correlate Releases & Environments with Builds
    let cicdCounts = {
      deployed: 0,
      deploy_failed: 0,
      deploy_pending: 0,
      build_failed: 0,
      in_progress: 0,
      build_only: 0,
      canceled: 0
    };

    const processedRuns = await Promise.all(allBuilds.map(async (b, idx) => {
      let rawResult = (b.result || b.status || 'unknown').toLowerCase();
      let buildResult = 'unknown';

      if (rawResult.includes('succeed') || rawResult.includes('success')) {
        buildResult = rawResult.includes('partially') ? 'partiallySucceeded' : 'succeeded';
      } else if (rawResult.includes('fail')) {
        buildResult = 'failed';
      } else if (rawResult.includes('progress') || rawResult.includes('notstarted') || rawResult.includes('running')) {
        buildResult = 'inProgress';
      } else if (rawResult.includes('cancel')) {
        buildResult = 'canceled';
      } else if (rawResult.includes('partially')) {
        buildResult = 'partiallySucceeded';
      } else {
        buildResult = rawResult;
      }

      // Resolve Trigger Reason
      let triggerReason = b.reason || 'Manual';
      if (triggerReason === 'individualCI' || triggerReason === 'batchedCI') triggerReason = 'CI Trigger';
      if (triggerReason === 'schedule') triggerReason = 'Scheduled';
      if (triggerReason === 'pullRequest') triggerReason = 'PR Validation';

      // Format branch name
      let branchName = (b.sourceBranch || '-').replace(/^refs\/heads\//, '').replace(/^refs\/pull\//, 'PR #');

      // STRICT Pipeline Definition and Build ID matching
      const buildIdStr = String(b.id);
      const buildNumStr = String(b.buildNumber || '').trim();
      const buildDefId = b.definition?.id ? String(b.definition.id) : null;
      const buildDefName = (b.definition?.name || b.name || '').trim().toLowerCase();

      let linkedRelease = allReleases.find(r => {
        return (r.artifacts || []).some(a => {
          const defRef = a.definitionReference || {};
          
          // 1. Pipeline Definition Verification:
          // The artifact definition ID / name MUST match the build's definition ID / name
          const artDefId = defRef.definition?.id || a.sourceId;
          const artDefName = (defRef.definition?.name || a.alias || '').trim().toLowerCase().replace(/^_/, '');

          let defMatch = false;
          if (buildDefId && artDefId && String(artDefId) === buildDefId) {
            defMatch = true;
          } else if (artDefName && buildDefName && (artDefName === buildDefName || artDefName.includes(buildDefName) || buildDefName.includes(artDefName))) {
            defMatch = true;
          }

          // If the pipeline definition does not match, NEVER link this release
          if (!defMatch) {
            return false;
          }

          // 2. Exact Build ID or Build Number Verification
          const artBuildId = defRef.version?.id || defRef.buildId?.id;
          if (artBuildId && String(artBuildId) === buildIdStr) {
            return true;
          }

          const artBuildNum = (defRef.version?.name || '').trim();
          if (artBuildNum && buildNumStr && artBuildNum === buildNumStr) {
            return true;
          }

          return false;
        });
      });

      let environments = [];
      let releaseName = '';
      let releaseDefName = '';
      let releaseUrl = '';
      let releaseId = null;
      let latestDeployTimeRaw = null;
      let effectiveBuildFinishRaw = b.finishTime || null;

      if (linkedRelease) {
        releaseId = linkedRelease.id;
        releaseDefName = linkedRelease.releaseDefinition?.name || '';
        releaseName = releaseDefName && releaseDefName !== linkedRelease.name
          ? `${releaseDefName} (${linkedRelease.name})`
          : (linkedRelease.name || releaseDefName || 'Release Pipeline');
        if (!releaseDefName) releaseDefName = 'Release Pipeline';
        releaseUrl = linkedRelease._links?.web?.href || `https://dev.azure.com/${org}/${encodeURIComponent(project)}/_releaseProgress?_a=release-pipeline-progress&releaseId=${linkedRelease.id}`;

        // Fetch detailed release to get live, non-truncated environment statuses and step execution results
        const fullRelease = (await getFullRelease(releaseId)) || linkedRelease;
        const rawEnvironments = fullRelease.environments || linkedRelease.environments || [];

        const matchingDeployments = (allDeployments || []).filter(d => String(d.release?.id) === String(releaseId));
        matchingDeployments.forEach(d => {
          const comp = d.completedOn;
          if (comp && (!latestDeployTimeRaw || new Date(comp) > new Date(latestDeployTimeRaw))) {
            latestDeployTimeRaw = comp;
          }
        });

        environments = rawEnvironments.map(env => {
          if (env.deploySteps && env.deploySteps.length > 0) {
            env.deploySteps.forEach(step => {
              const sDate = step.lastModifiedOn || step.modifiedOn;
              if (sDate && (!latestDeployTimeRaw || new Date(sDate) > new Date(latestDeployTimeRaw))) {
                latestDeployTimeRaw = sDate;
              }
            });
          }
          if (env.modifiedOn && (!latestDeployTimeRaw || new Date(env.modifiedOn) > new Date(latestDeployTimeRaw))) {
            latestDeployTimeRaw = env.modifiedOn;
          }

          const normalizedEnvStatus = this.normalizeReleaseEnvStatus(env, releaseId, allDeployments);
          let displayStatus = 'Not Started';
          if (normalizedEnvStatus === 'succeeded') displayStatus = 'Succeeded';
          else if (normalizedEnvStatus === 'failed') displayStatus = 'Failed';
          else if (normalizedEnvStatus === 'inProgress') displayStatus = 'In Progress';
          else if (normalizedEnvStatus === 'canceled') displayStatus = 'Canceled';

          return {
            id: env.id,
            name: env.name || 'Environment',
            status: normalizedEnvStatus,
            rawStatus: displayStatus
          };
        });

      } else if (b.id) {
        // Verify authentic YAML Environment deployment records first, then genuine timeline stages
        const envRecs = yamlEnvRecordsByBuildId[String(b.id)] || [];
        let timelineRecords = [];
        try {
          const timelineUrl = `${encodeURIComponent(project)}/_apis/build/builds/${encodeURIComponent(b.id)}/timeline?api-version=6.0`;
          const tData = await window.HubApp.fetchAdo(cleanOrg, timelineUrl, auth);
          timelineRecords = tData.records || [];
        } catch (_) { }

        if (envRecs.length > 0) {
          releaseName = b.definition?.name || b.pipeline?.name || 'YAML Pipeline';
          releaseDefName = 'YAML Environment Deployment';
          releaseUrl = b._links?.web?.href || `https://dev.azure.com/${encodeURIComponent(cleanOrg)}/${encodeURIComponent(project)}/_build/results?buildId=${encodeURIComponent(b.id)}`;
          environments = envRecs.map(rec => {
            if (rec.finishTime && (!latestDeployTimeRaw || new Date(rec.finishTime) > new Date(latestDeployTimeRaw))) {
              latestDeployTimeRaw = rec.finishTime;
            }
            let normStatus = 'notStarted';
            if (rec.result.includes('succeed') || rec.result.includes('success') || rec.result === 'succeededwithissues') normStatus = 'succeeded';
            else if (rec.result.includes('fail') || rec.result.includes('abandon')) normStatus = 'failed';
            else if (rec.result.includes('cancel') || rec.result.includes('skip')) normStatus = 'canceled';
            else if (!rec.finishTime) normStatus = 'inProgress';

            let displayStatus = 'Not Started';
            if (normStatus === 'succeeded') displayStatus = 'Succeeded';
            else if (normStatus === 'failed') displayStatus = 'Failed';
            else if (normStatus === 'inProgress') displayStatus = 'In Progress';
            else if (normStatus === 'canceled') displayStatus = 'Canceled';

            return {
              id: rec.envId,
              name: rec.envName,
              status: normStatus,
              rawStatus: displayStatus
            };
          });
        } else {
          const stages = timelineRecords.filter(r => r.type === 'Stage');
          const deployStages = stages.filter(s => {
            const sName = (s.name || '').toLowerCase();
            return sName.includes('deploy') || sName.includes('release') || sName.includes('prod') || sName.includes('staging') || sName.includes('uat') || sName.includes('qa');
          });
          if (deployStages.length > 0) {
            releaseName = b.definition?.name || b.pipeline?.name || 'Pipeline';
            releaseDefName = 'YAML Multi-Stage Deployment';
            releaseUrl = b._links?.web?.href || `https://dev.azure.com/${encodeURIComponent(cleanOrg)}/${encodeURIComponent(project)}/_build/results?buildId=${encodeURIComponent(b.id)}`;

            environments = deployStages.map(s => {
              if (s.finishTime && (!latestDeployTimeRaw || new Date(s.finishTime) > new Date(latestDeployTimeRaw))) {
                latestDeployTimeRaw = s.finishTime;
              }
              let normStatus = 'notStarted';
              const sResult = (s.result || '').toLowerCase();
              const sState = (s.state || '').toLowerCase();
              if (sResult.includes('succeed') || sResult.includes('success') || sResult === 'succeededwithissues') normStatus = 'succeeded';
              else if (sResult.includes('fail') || sResult.includes('reject')) normStatus = 'failed';
              else if (sResult.includes('cancel') || sResult.includes('skip')) normStatus = 'canceled';
              else if (sState === 'inprogress' || sResult.includes('inprog') || sResult.includes('running')) normStatus = 'inProgress';

              let displayStatus = 'Not Started';
              if (normStatus === 'succeeded') displayStatus = 'Succeeded';
              else if (normStatus === 'failed') displayStatus = 'Failed';
              else if (normStatus === 'inProgress') displayStatus = 'In Progress';
              else if (normStatus === 'canceled') displayStatus = 'Canceled';

              return {
                id: s.id,
                name: s.name,
                status: normStatus,
                rawStatus: displayStatus
              };
            });
          }
        }
        b._cachedTimeline = timelineRecords;

        if (environments.length > 0) {
          const allStages = timelineRecords.filter(r => r.type === 'Stage');
          const isDeployStageName = (name) => {
            const s = (name || '').toLowerCase();
            return s.includes('deploy') || s.includes('release') || s.includes('prod') || s.includes('staging') || s.includes('uat') || s.includes('qa');
          };
          const nonDeployStageFinishes = allStages
            .filter(s => !isDeployStageName(s.name) && s.finishTime)
            .map(s => new Date(s.finishTime))
            .filter(d => !isNaN(d.getTime()))
            .sort((a, b) => b - a);

          if (nonDeployStageFinishes.length > 0 && latestDeployTimeRaw && nonDeployStageFinishes[0] <= new Date(latestDeployTimeRaw)) {
            effectiveBuildFinishRaw = nonDeployStageFinishes[0].toISOString();
          } else if (b.finishTime && latestDeployTimeRaw && new Date(latestDeployTimeRaw) < new Date(b.finishTime)) {
            // Single-stage YAML run: environment record finishes just before post-job run completion
            latestDeployTimeRaw = b.finishTime;
          }
        }
      }

      // Determine Overall Unified CI/CD Status strictly from authentic build & deployment telemetry
      let overallCicdState = 'build_only';
      let overallStatusLabel = 'Build Succeeded (No Deployment)';

      if (buildResult === 'failed') {
        overallCicdState = 'build_failed';
        overallStatusLabel = 'Build Failed';
        cicdCounts.build_failed++;
      } else if (buildResult === 'inProgress') {
        overallCicdState = 'in_progress';
        overallStatusLabel = 'Building...';
        cicdCounts.in_progress++;
      } else if (buildResult === 'canceled') {
        overallCicdState = 'canceled';
        overallStatusLabel = 'Build Canceled';
        cicdCounts.canceled++;
      } else if (buildResult === 'succeeded' || buildResult === 'partiallySucceeded') {
        if (environments.length > 0) {
          const succeededEnvs = environments.filter(e => e.status === 'succeeded');
          const failedEnvs = environments.filter(e => e.status === 'failed');
          const inProgressEnvs = environments.filter(e => e.status === 'inProgress');
          const canceledEnvs = environments.filter(e => e.status === 'canceled');

          if (failedEnvs.length > 0) {
            overallCicdState = 'deploy_failed';
            overallStatusLabel = `Deploy Failed (${failedEnvs[0].name})`;
            cicdCounts.deploy_failed++;
          } else if (inProgressEnvs.length > 0) {
            overallCicdState = 'in_progress';
            overallStatusLabel = `Deploying (${inProgressEnvs[0].name})...`;
            cicdCounts.in_progress++;
          } else if (succeededEnvs.length > 0) {
            overallCicdState = 'deployed';
            overallStatusLabel = succeededEnvs.length === environments.length
              ? 'Deployment Completed'
              : `Deployed (${succeededEnvs.length}/${environments.length} Envs)`;
            cicdCounts.deployed++;
          } else if (canceledEnvs.length === environments.length) {
            overallCicdState = 'deploy_canceled';
            overallStatusLabel = 'Deployment Canceled';
            cicdCounts.canceled++;
          } else {
            overallCicdState = 'deploy_pending';
            overallStatusLabel = 'Awaiting Deployment';
            cicdCounts.deploy_pending++;
          }
        } else {
          overallCicdState = 'build_only';
          overallStatusLabel = 'Build Succeeded (No Deployment)';
          cicdCounts.build_only++;
        }
      }

      const buildFinishTime = effectiveBuildFinishRaw ? new Date(effectiveBuildFinishRaw).toLocaleString() : (b.startTime ? 'Building since ' + new Date(b.startTime).toLocaleTimeString() : 'Pending Queue');

      let deployFinishTime = '—';
      if (environments.length > 0) {
        if (latestDeployTimeRaw && (overallCicdState === 'deployed' || overallCicdState === 'deploy_failed')) {
          deployFinishTime = new Date(latestDeployTimeRaw).toLocaleString();
        } else if (overallCicdState === 'in_progress') {
          deployFinishTime = 'Deploying...';
        } else if (overallCicdState === 'deploy_pending') {
          deployFinishTime = 'Pending';
        } else if (overallCicdState === 'deploy_canceled') {
          deployFinishTime = 'Canceled';
        }
      }

      const durationFormatted = this.formatDuration(b.startTime, b.finishTime);
      const durationSec = b.startTime && b.finishTime ? Math.max(0, Math.floor((new Date(b.finishTime) - new Date(b.startTime)) / 1000)) : 0;
      const pipelineType = (b.definition?.type === 1 || b.process?.type === 1) ? 'Designer' : 'YAML';
      const repoName = b.repository?.name || '—';
      const pipelineId = b.definition?.id || b.pipeline?.id || '—';

      return {
        id: b.id || idx,
        pipelineId: pipelineId,
        pipelineType: pipelineType,
        projectName: project,
        repoName: repoName,
        durationFormatted: durationFormatted,
        durationSec: durationSec,
        name: b.definition?.name || b.pipeline?.name || 'Pipeline Definition',
        buildNumber: b.buildNumber || `#${b.id}`,
        branch: branchName,
        trigger: triggerReason,
        author: b.requestedFor?.displayName || b.requestedBy?.displayName || 'Automated Service',
        authorEmail: b.requestedFor?.uniqueName || b.requestedBy?.uniqueName || 'service-principal@azure.net',
        buildResult: buildResult,
        rawBuildResult: b.result || b.status || 'N/A',
        agentPool: b.queue?.pool?.name || b.queue?.name || 'Azure Pipelines (Hosted Runners)',
        startTime: b.startTime ? new Date(b.startTime).toLocaleString() : 'N/A',
        finishTime: buildFinishTime,
        buildFinishTime: buildFinishTime,
        deployFinishTime: deployFinishTime,
        sourceVersion: b.sourceVersion ? b.sourceVersion.substring(0, 8) : 'HEAD',
        url: b._links?.web?.href || `https://dev.azure.com/${encodeURIComponent(cleanOrg)}/${encodeURIComponent(project)}/_build/results?buildId=${encodeURIComponent(b.id)}`,
        rawObject: b,
        // Release Data
        hasRelease: environments.length > 0,
        releaseId: releaseId,
        releaseName: releaseName,
        releaseDefName: releaseDefName,
        releaseUrl: releaseUrl,
        environments: environments,
        overallCicdState: overallCicdState,
        overallStatusLabel: overallStatusLabel
      };
    }));

    // 4. Apply Deployment Filter
    let filtered = processedRuns;
    if (deployFilter === 'deployed') {
      filtered = processedRuns.filter(r => r.overallCicdState === 'deployed');
    } else if (deployFilter === 'deploy_failed') {
      filtered = processedRuns.filter(r => r.overallCicdState === 'deploy_failed');
    } else if (deployFilter === 'in_progress') {
      filtered = processedRuns.filter(r => r.overallCicdState === 'in_progress');
    } else if (deployFilter === 'build_failed') {
      filtered = processedRuns.filter(r => r.overallCicdState === 'build_failed');
    }

    this.allProcessedRuns = processedRuns;
    this.runs = filtered;
    this.index = 0;

    this.initEvents();
    this.syncProjectDropdowns(project);

    // Compute accurate metrics for 6 dynamic summary cards (distinguishing builds vs deployments)
    const totalRuns = processedRuns.length;
    const successfulRuns = processedRuns.filter(r => r.buildResult === 'succeeded' || r.buildResult === 'partiallySucceeded').length;
    const failedRuns = processedRuns.filter(r => r.buildResult === 'failed').length;
    const queuedRuns = processedRuns.filter(r => (r.rawObject?.status || '').toLowerCase() === 'notstarted').length;
    const runningRuns = processedRuns.filter(r => (r.buildResult === 'inProgress' || r.overallCicdState === 'in_progress') && (r.rawObject?.status || '').toLowerCase() !== 'notstarted').length;
    const cancelledRuns = processedRuns.filter(r => r.buildResult === 'canceled' || r.overallCicdState === 'canceled').length;

    const evaluated = successfulRuns + failedRuns;
    const successRate = evaluated > 0 ? Math.round((successfulRuns / evaluated) * 100) : null;

    const completedWithDuration = processedRuns.filter(r => r.durationSec > 0);
    const avgSec = completedWithDuration.length > 0
      ? Math.round(completedWithDuration.reduce((acc, r) => acc + r.durationSec, 0) / completedWithDuration.length)
      : 0;
    const avgDurationStr = avgSec > 0 ? `${Math.floor(avgSec / 60)}m ${avgSec % 60}s` : '—';

    // Update 6 Dynamic Summary Cards
    const elPipeTotal = document.getElementById('pipeValTotal');
    if (elPipeTotal) elPipeTotal.textContent = totalRuns;
    const elPipeRate = document.getElementById('pipeChipSuccessRate');
    if (elPipeRate) elPipeRate.textContent = successRate !== null ? `${successRate}% Build Pass` : 'Insufficient Data';

    const elPipeSuccess = document.getElementById('pipeValSuccessful');
    if (elPipeSuccess) elPipeSuccess.textContent = successfulRuns;
    const elPipeSuccessCount = document.getElementById('pipeChipSuccessCount');
    if (elPipeSuccessCount) elPipeSuccessCount.textContent = `${successfulRuns} Passed`;

    const elPipeFailed = document.getElementById('pipeValFailed');
    if (elPipeFailed) elPipeFailed.textContent = failedRuns;
    const elPipeFailedCount = document.getElementById('pipeChipFailedCount');
    if (elPipeFailedCount) elPipeFailedCount.textContent = `${failedRuns} Failed`;

    const elPipeRunning = document.getElementById('pipeValRunning');
    if (elPipeRunning) elPipeRunning.textContent = runningRuns;
    const elPipeRunningCount = document.getElementById('pipeChipRunningCount');
    if (elPipeRunningCount) elPipeRunningCount.textContent = `${runningRuns} Running`;

    const elPipeCancelled = document.getElementById('pipeValCancelled');
    if (elPipeCancelled) elPipeCancelled.textContent = cancelledRuns;
    const elPipeCancelledCount = document.getElementById('pipeChipCancelledCount');
    if (elPipeCancelledCount) elPipeCancelledCount.textContent = `${cancelledRuns} Cancelled`;

    const elPipeQueued = document.getElementById('pipeValQueued');
    if (elPipeQueued) elPipeQueued.textContent = queuedRuns;
    const elPipeAvgDur = document.getElementById('pipeChipAvgDuration');
    if (elPipeAvgDur) elPipeAvgDur.textContent = `Avg: ${avgDurationStr}`;

    const elPipeLastUpd = document.getElementById('pipeLastUpdatedText');
    if (elPipeLastUpd) elPipeLastUpd.textContent = `Last updated: ${new Date().toLocaleTimeString(undefined, { hour12: false })}`;

    // 5. Update KPI cards
    const buildsPassed = processedRuns.filter(r => r.buildResult === 'succeeded').length;
    const fullyDeployed = processedRuns.filter(r => r.overallCicdState === 'deployed').length;

    window.HubApp.setKpis(
      project,
      'Total CI/CD Runs',
      processedRuns.length,
      'Builds Passed',
      buildsPassed,
      'Deployment Completed',
      fullyDeployed
    );

    this.render(false);

    // 6. Render Chart with Unified CI/CD Breakdown (distinguishing Build-Only from Deployed)
    const chartLabels = ['Deployed', 'Build Only', 'In Progress', 'Deploy Failed', 'Build Failed', 'Canceled'];
    const chartVals = [
      cicdCounts.deployed,
      cicdCounts.build_only,
      cicdCounts.in_progress,
      cicdCounts.deploy_failed,
      cicdCounts.build_failed,
      cicdCounts.canceled
    ];

    window.HubApp.renderChart(chartLabels, chartVals, 'CI/CD Build & Deployment Delivery Matrix');
  },

  getBuildBadge(result) {
    const res = (result || '').toLowerCase();
    if (res === 'succeeded' || res === 'success') {
      return `
        <span class="badge badge-succeeded">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"></polyline></svg>
          Build Passed
        </span>
      `;
    } else if (res === 'failed' || res === 'failure') {
      return `
        <span class="badge badge-failed">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
          Build Failed
        </span>
      `;
    } else if (res.includes('progress') || res.includes('build') || res === 'inprogress' || res === 'notstarted' || res === 'running') {
      return `
        <span class="badge badge-inprogress" style="font-weight:700;">
          <svg class="spinner-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
            <path d="M21 12a9 9 0 1 1-6.219-8.56"></path>
          </svg>
          Building...
        </span>
      `;
    }
    return `<span class="badge badge-canceled">${this.escapeHtml(result)}</span>`;
  },

  getReleasePills(run) {
    if (!run.hasRelease || !run.environments || run.environments.length === 0) {
      return '<span style="font-size:12px; font-style:italic; color:var(--text-muted);">No linked release</span>';
    }

    const envPills = run.environments.map(env => {
      let badgeClass = 'badge-canceled';
      let icon = '-';
      if (env.status === 'succeeded') {
        badgeClass = 'badge-succeeded';
        icon = '&#10003;';
      } else if (env.status === 'failed') {
        badgeClass = 'badge-failed';
        icon = '&#10005;';
      } else if (env.status === 'inProgress') {
        badgeClass = 'badge-inprogress';
        icon = '&#9203;';
      } else if (env.status === 'canceled') {
        badgeClass = 'badge-canceled';
        icon = 'Canceled';
      } else {
        badgeClass = 'badge-canceled';
        icon = 'Pending';
      }

      const safeEnvName = this.escapeHtml(env.name);
      const safeRawStatus = this.escapeHtml(env.rawStatus);
      return `<span class="badge ${badgeClass}" style="font-size:10.5px; padding:2px 7px; margin-right:3px; margin-bottom:3px; display:inline-flex; align-items:center;" title="${safeEnvName}: ${safeRawStatus}">${safeEnvName}: ${icon}</span>`;
    }).join('');

    return `
      <div>
        <strong style="font-size:12px; font-weight:700; color:var(--text-main); display:block; margin-bottom:3px;">${this.escapeHtml(run.releaseName || 'Release')}</strong>
        <div style="display:flex; flex-wrap:wrap; gap:2px; align-items:center;">${envPills}</div>
      </div>
    `;
  },

  getCicdBadge(state, label) {
    const safeLabel = label ? this.escapeHtml(label) : '';
    if (state === 'deployed') {
      return `
        <span class="badge badge-succeeded" style="font-weight:700;">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>
          ${safeLabel || 'Deployment Completed'}
        </span>
      `;
    }
    if (state === 'build_only') {
      return `
        <span class="badge badge-blue" style="font-weight:700;">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"></polyline></svg>
          ${safeLabel || 'Build Succeeded (No Deployment)'}
        </span>
      `;
    }
    if (state === 'deploy_pending') {
      return `
        <span class="badge badge-warning" style="font-weight:700;">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>
          ${safeLabel || 'Awaiting Deployment'}
        </span>
      `;
    }
    if (state === 'deploy_failed') {
      return `
        <span class="badge badge-failed" style="font-weight:700;">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"></circle><line x1="15" y1="9" x2="9" y2="15"></line><line x1="9" y1="9" x2="15" y2="15"></line></svg>
          ${safeLabel || 'Deploy Failed'}
        </span>
      `;
    }
    if (state === 'build_failed') {
      return `
        <span class="badge badge-failed" style="font-weight:700;">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
          Build Failed
        </span>
      `;
    }
    if (state === 'in_progress') {
      return `
        <span class="badge badge-inprogress" style="font-weight:700;">
          <svg class="spinner-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
            <path d="M21 12a9 9 0 1 1-6.219-8.56"></path>
          </svg>
          ${safeLabel || 'Building / Deploying...'}
        </span>
      `;
    }
    if (state === 'canceled' || state === 'deploy_canceled') {
      return `
        <span class="badge badge-canceled" style="font-weight:700;">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"></circle><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"></line></svg>
          ${safeLabel || 'Canceled'}
        </span>
      `;
    }
    return `
      <span class="badge badge-canceled" style="font-weight:700;">
        ${safeLabel || this.escapeHtml(state || 'Unknown')}
      </span>
    `;
  },

  getBuildTimeHtml(r) {
    const res = (r.buildResult || '').toLowerCase();
    if (res === 'succeeded' || res === 'success') {
      return `
        <div style="display:flex; align-items:center; gap:6px;">
          <svg viewBox="0 0 24 24" fill="none" stroke="#107c10" stroke-width="3" style="width:13px; height:13px; color:#107c10; flex-shrink:0;"><polyline points="20 6 9 17 4 12"></polyline></svg>
          <span style="color:var(--text-main); font-weight:600;">${r.buildFinishTime}</span>
        </div>
      `;
    } else if (res === 'failed' || res === 'failure') {
      return `
        <div style="display:flex; align-items:center; gap:6px;">
          <svg viewBox="0 0 24 24" fill="none" stroke="#d13438" stroke-width="3" style="width:13px; height:13px; color:#d13438; flex-shrink:0;"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
          <span style="color:#d13438; font-weight:600;">${r.buildFinishTime}</span>
        </div>
      `;
    } else if (res.includes('prog') || res.includes('build') || res === 'inprogress' || res === 'notstarted' || r.buildFinishTime.includes('Building')) {
      return `
        <div style="display:flex; align-items:center; gap:6px;">
          <svg class="spinner-icon" viewBox="0 0 24 24" fill="none" stroke="#0078d4" stroke-width="2.5" style="width:13px; height:13px; color:#0078d4; flex-shrink:0;"><path d="M21 12a9 9 0 1 1-6.219-8.56"></path></svg>
          <span style="color:#0078d4; font-weight:600;">${r.buildFinishTime}</span>
        </div>
      `;
    }
    return `
      <div style="display:flex; align-items:center; gap:6px; color:var(--text-secondary);">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:12px; height:12px; color:var(--text-muted);"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 14 14"></polyline></svg>
        <span>${r.buildFinishTime}</span>
      </div>
    `;
  },

  getDeployTimeHtml(r) {
    const st = (r.overallCicdState || '').toLowerCase();
    const timeStr = r.deployFinishTime || '-';
    
    if (st === 'deployed' && timeStr !== '-') {
      return `
        <div style="display:flex; align-items:center; gap:6px;">
          <svg viewBox="0 0 24 24" fill="none" stroke="#107c10" stroke-width="3" style="width:13px; height:13px; color:#107c10; flex-shrink:0;"><polyline points="20 6 9 17 4 12"></polyline></svg>
          <span style="color:var(--text-main); font-weight:600;">${timeStr}</span>
        </div>
      `;
    } else if (st === 'deploy_failed' || (timeStr.toLowerCase().includes('fail') && timeStr !== '-')) {
      return `
        <div style="display:flex; align-items:center; gap:6px;">
          <svg viewBox="0 0 24 24" fill="none" stroke="#d13438" stroke-width="3" style="width:13px; height:13px; color:#d13438; flex-shrink:0;"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
          <span style="color:#d13438; font-weight:600;">${timeStr}</span>
        </div>
      `;
    } else if (st === 'in_progress' || timeStr.includes('Progress') || timeStr.includes('Deploying')) {
      return `
        <div style="display:flex; align-items:center; gap:6px;">
          <svg class="spinner-icon" viewBox="0 0 24 24" fill="none" stroke="#0078d4" stroke-width="2.5" style="width:13px; height:13px; color:#0078d4; flex-shrink:0;"><path d="M21 12a9 9 0 1 1-6.219-8.56"></path></svg>
          <span style="color:#0078d4; font-weight:600;">${timeStr}</span>
        </div>
      `;
    }
    return `
      <div style="display:flex; align-items:center; gap:6px; color:var(--text-muted);">
        <span>-</span>
      </div>
    `;
  },

  getTriggeredByHtml(r) {
    const rawName = r.author || 'Automated Service';
    const rawEmail = r.authorEmail && r.authorEmail !== 'service-principal@azure.net' ? r.authorEmail : '';
    const authorName = this.escapeHtml(rawName);
    const authorEmail = this.escapeHtml(rawEmail);
    const initials = this.escapeHtml(rawName.split(' ').map(p => p[0]).filter(Boolean).slice(0, 2).join('').toUpperCase() || 'AZ');
    const isService = rawName.toLowerCase().includes('service') || rawName.toLowerCase().includes('microsoft') || rawName.toLowerCase().includes('build');
    const avatarBg = isService ? '#0078d4' : '#7c3aed';

    return `
      <div style="display:flex; align-items:center; gap:8px;">
        <div style="width:24px; height:24px; border-radius:50%; background:${avatarBg}; color:#ffffff; font-size:10px; font-weight:700; display:flex; align-items:center; justify-content:center; flex-shrink:0;">
          ${initials}
        </div>
        <div style="min-width:0; max-width:180px;">
          <div style="font-weight:600; font-size:12.5px; color:var(--text-main); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" title="${authorName}">
            ${authorName}
          </div>
          ${authorEmail ? `<div style="font-size:11px; color:var(--text-muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" title="${authorEmail}">${authorEmail}</div>` : ''}
        </div>
      </div>
    `;
  },

  filterAndRender() {
    let list = this.allProcessedRuns;

    if (this.searchTerm) {
      const q = this.searchTerm;
      list = list.filter(r => {
        return (
          (r.name && r.name.toLowerCase().includes(q)) ||
          (r.branch && r.branch.toLowerCase().includes(q)) ||
          (r.author && r.author.toLowerCase().includes(q)) ||
          (r.repoName && r.repoName.toLowerCase().includes(q)) ||
          String(r.id).includes(q)
        );
      });
    }

    if (this.deploymentFilter && this.deploymentFilter !== 'all') {
      const df = this.deploymentFilter.toLowerCase();
      if (df === 'deployed') list = list.filter(r => r.overallCicdState === 'deployed');
      else if (df === 'deploy_failed') list = list.filter(r => r.overallCicdState === 'deploy_failed');
      else if (df === 'in_progress') list = list.filter(r => r.overallCicdState === 'in_progress');
      else if (df === 'build_failed') list = list.filter(r => r.overallCicdState === 'build_failed');
    }

    this.runs = list;
    this.index = 0;
    this.render(false);
  },

  render(append = false) {
    const tbody = document.getElementById('pipelineTableBody');
    if (!tbody) return;
    if (!append) tbody.innerHTML = '';

    const statsEl = document.getElementById('pipelineTableStats');
    if (statsEl) {
      statsEl.textContent = `${this.runs.length} runs`;
    }

    if (this.runs.length === 0) {
      tbody.innerHTML = '<tr><td colspan="8" class="p-4 text-center text-slate-400">No matching build or release runs found for this project.</td></tr>';
      document.getElementById('seeMorePipelinesContainer')?.classList.add('hidden');
      return;
    }

    const slice = this.runs.slice(this.index, this.index + this.pageSize);

    slice.forEach((r, localIdx) => {
      const globalIdx = this.index + localIdx;
      const buildBadge = this.getBuildBadge(r.buildResult);
      const releasePills = this.getReleasePills(r);
      const cicdBadge = this.getCicdBadge(r.overallCicdState, r.overallStatusLabel);
      const buildTimeHtml = this.getBuildTimeHtml(r);
      const deployTimeHtml = this.getDeployTimeHtml(r);
      const triggeredByHtml = this.getTriggeredByHtml(r);

      const tr = document.createElement('tr');
      tr.title = 'Click to open Azure Blade Telemetry for Build & Release details';
      tr.style.cursor = 'pointer';
      const safeRunUrl = this.escapeHtml(this.sanitizeUrl(r.url, '#'));
      tr.innerHTML = `
        <td>
          <div style="display:flex; flex-direction:column; gap:2px;">
            <strong style="color:var(--text-main); font-size:12.5px; font-weight:700;">${this.escapeHtml(r.name)}</strong>
            <a href="${safeRunUrl}" target="_blank" rel="noopener noreferrer" class="commit-hash-link" style="color:var(--azure-blue); font-size:11.5px; text-decoration:none; width:fit-content;">${this.escapeHtml(r.buildNumber)}</a>
          </div>
        </td>
        <td>
          <div style="display:flex; flex-direction:column; gap:2px;">
            <div><span class="badge badge-purple" style="font-size:10.5px; padding:2px 8px; border-radius:12px;">${this.escapeHtml(r.branch)}</span></div>
            <span style="font-size:11px; color:var(--text-muted);">${this.escapeHtml(r.trigger)}</span>
          </div>
        </td>
        <td>${triggeredByHtml}</td>
        <td>${buildBadge}</td>
        <td>${releasePills}</td>
        <td>${cicdBadge}</td>
        <td style="white-space:nowrap;">${buildTimeHtml}</td>
        <td style="white-space:nowrap;">${deployTimeHtml}</td>
      `;

      tr.addEventListener('click', (e) => {
        if (e.target.closest('a')) return;
        this.openRunBlade(globalIdx);
      });
      tbody.appendChild(tr);
    });

    this.index += slice.length;

    const rem = this.runs.length - this.index;
    const moreBtn = document.getElementById('seeMorePipelinesContainer');
    if (moreBtn) {
      moreBtn.classList.toggle('hidden', rem <= 0);
      const counter = document.getElementById('pipelinesRemainingCount');
      if (counter) counter.textContent = rem;
    }
  },
  async fetchGenuineBuildTelemetry(run) {
    if (!run || !run.id || run._telemetryLoaded) return;
    const cleanOrg = window.AzdoSecurity ? window.AzdoSecurity.sanitizeOrgSlug(this.currentOrg) : this.currentOrg;
    const auth = (window.AzdoSecurity && window.AzdoSecurity.getAuthHeader()) || '';
    if (!cleanOrg || !auth || !this.currentProject) {
      run._telemetryError = 'Authentication session unavailable.';
      return;
    }

    run._telemetryLoading = true;
    try {
      const [timelineRes, artifactsRes, logsIndexRes] = await Promise.allSettled([
        window.HubApp.fetchAdo(cleanOrg, `${encodeURIComponent(this.currentProject)}/_apis/build/builds/${encodeURIComponent(run.id)}/timeline?api-version=7.1-preview.2`, auth),
        window.HubApp.fetchAdo(cleanOrg, `${encodeURIComponent(this.currentProject)}/_apis/build/builds/${encodeURIComponent(run.id)}/artifacts?api-version=7.1-preview.5`, auth),
        window.HubApp.fetchAdo(cleanOrg, `${encodeURIComponent(this.currentProject)}/_apis/build/builds/${encodeURIComponent(run.id)}/logs?api-version=7.1-preview.2`, auth)
      ]);

      run._timelineRecords = timelineRes.status === 'fulfilled' ? (timelineRes.value?.records || []) : [];
      run._artifacts = artifactsRes.status === 'fulfilled' ? (artifactsRes.value?.value || []) : [];
      const logEntries = logsIndexRes.status === 'fulfilled' ? (logsIndexRes.value?.value || []) : [];
      run._logEntries = logEntries;

      if (logEntries.length > 0) {
        // Fetch up to 2 most informative logs (prefer failed task logs or final log entries)
        const failedIds = new Set(
          run._timelineRecords
            .filter(r => (r.result || '').toLowerCase() === 'failed' && r.log?.id)
            .map(r => r.log.id)
        );
        const sortedEntries = [...logEntries].sort((a, b) => {
          const aFail = failedIds.has(a.id) ? 1 : 0;
          const bFail = failedIds.has(b.id) ? 1 : 0;
          if (aFail !== bFail) return bFail - aFail;
          return (b.id || 0) - (a.id || 0);
        }).slice(0, 2);

        const fetchedLogs = await Promise.all(sortedEntries.map(async (entry) => {
          try {
            const logUrl = `https://dev.azure.com/${encodeURIComponent(cleanOrg)}/${encodeURIComponent(this.currentProject)}/_apis/build/builds/${encodeURIComponent(run.id)}/logs/${encodeURIComponent(entry.id)}?api-version=7.1-preview.2`;
            const res = await fetch(logUrl, { headers: { 'Authorization': auth, 'Accept': 'text/plain, application/json' } });
            if (!res.ok) return { id: entry.id, lines: [`[HTTP ${res.status}] Unable to retrieve log #${entry.id}.`] };
            const ct = (res.headers.get('content-type') || '').toLowerCase();
            if (ct.includes('application/json')) {
              const j = await res.json();
              return { id: entry.id, lines: Array.isArray(j.value) ? j.value : [JSON.stringify(j)] };
            }
            const text = await res.text();
            return { id: entry.id, lines: text.split(/\r?\n/).slice(-120) };
          } catch (err) {
            return { id: entry.id, lines: [`[Error retrieving log #${entry.id}: ${err.message}]`] };
          }
        }));
        run._fetchedLogs = fetchedLogs;
      } else {
        run._fetchedLogs = [];
      }
      run._telemetryLoaded = true;
    } catch (e) {
      run._telemetryError = e.message || 'Unable to retrieve build timeline or logs.';
    } finally {
      run._telemetryLoading = false;
    }
  },

  renderRunStagesHtml(run) {
    if (run._telemetryLoading && !run._telemetryLoaded) {
      return `<div class="blade-section"><p class="text-muted" style="font-size:13px;">Loading authentic build timeline &amp; stage records from Azure DevOps...</p></div>`;
    }
    const records = run._timelineRecords || run.rawObject?._cachedTimeline || [];
    const stagesAndJobs = records.filter(r => r.type === 'Stage' || r.type === 'Job' || r.type === 'Phase');
    const artifacts = run._artifacts || [];

    const normalizeNodeState = (rec) => {
      const res = (rec.result || '').toLowerCase();
      const st = (rec.state || '').toLowerCase();
      if (res === 'succeeded' || res === 'succeededwithissues') return 'succeeded';
      if (res === 'failed' || res === 'abandoned') return 'failed';
      if (st === 'inprogress') return 'in-progress';
      return 'pending';
    };

    const nodeIcon = (cls) => {
      if (cls === 'succeeded') return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"></polyline></svg>';
      if (cls === 'failed') return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>';
      if (cls === 'in-progress') return '<span class="pulse-dot pulse-blue"></span>';
      return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle></svg>';
    };

    return `
      <div class="blade-section">
        <div class="blade-section-title">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline></svg>
          Authentic Build Timeline &amp; Deployment Stages
        </div>
        ${stagesAndJobs.length === 0 && !run.hasRelease ? `
          <p class="text-muted" style="font-size:13px;">No timeline stage/job records were returned by Azure DevOps for this build.</p>
        ` : `
          <div class="stage-flow-container" style="flex-wrap:wrap; gap:12px 6px;">
            ${stagesAndJobs.map((rec, i) => {
              const cls = normalizeNodeState(rec);
              const dur = this.formatDuration(rec.startTime, rec.finishTime);
              const label = rec.result || rec.state || 'Unknown';
              return `
                ${i > 0 ? `<div class="stage-flow-connector ${cls === 'succeeded' || cls === 'in-progress' ? 'active' : ''}"></div>` : ''}
                <div class="stage-node ${cls}">
                  <div class="stage-node-icon">${nodeIcon(cls)}</div>
                  <span class="stage-node-name">${this.escapeHtml(rec.name || rec.type)}</span>
                  <span class="stage-node-time">${this.escapeHtml(label)} (${this.escapeHtml(dur)})</span>
                </div>
              `;
            }).join('')}
            ${run.hasRelease ? run.environments.map((env, i) => {
              const cls = env.status === 'succeeded' ? 'succeeded' : (env.status === 'failed' ? 'failed' : (env.status === 'inProgress' ? 'in-progress' : 'pending'));
              return `
                ${(stagesAndJobs.length > 0 || i > 0) ? `<div class="stage-flow-connector ${cls === 'succeeded' || cls === 'in-progress' ? 'active' : ''}"></div>` : ''}
                <div class="stage-node ${cls}">
                  <div class="stage-node-icon">${nodeIcon(cls)}</div>
                  <span class="stage-node-name">${this.escapeHtml(env.name)}</span>
                  <span class="stage-node-time">${this.escapeHtml(env.rawStatus)}</span>
                </div>
              `;
            }).join('') : ''}
          </div>
        `}
      </div>

      <div class="blade-section">
        <div class="blade-section-title">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path></svg>
          Published Artifacts (${artifacts.length}) &amp; Release Gates
        </div>
        ${artifacts.length > 0 ? `
          <div style="margin-bottom:10px; display:flex; flex-wrap:wrap; gap:6px;">
            ${artifacts.map(a => `<span class="badge badge-blue">${this.escapeHtml(a.name)} (${this.escapeHtml(a.resource?.type || 'Artifact')})</span>`).join('')}
          </div>
        ` : `<p class="text-muted" style="font-size:12px; margin-bottom:10px;">No published build artifacts recorded.</p>`}
        <table style="font-size:12px;">
          <thead>
            <tr><th>PHASE</th><th>TARGET SCOPE</th><th>RESULT</th></tr>
          </thead>
          <tbody>
            <tr>
              <td><code>CI Build</code></td>
              <td>Build #${this.escapeHtml(run.buildNumber)}</td>
              <td>${this.getBuildBadge(run.buildResult)}</td>
            </tr>
            ${run.hasRelease ? run.environments.map(env => `
              <tr>
                <td><code>CD Release Gate</code></td>
                <td>${this.escapeHtml(run.releaseName)} &gt; ${this.escapeHtml(env.name)}</td>
                <td><span class="badge ${env.status === 'succeeded' ? 'badge-succeeded' : (env.status === 'failed' ? 'badge-failed' : 'badge-canceled')}">${this.escapeHtml(env.rawStatus)}</span></td>
              </tr>
            `).join('') : `
              <tr>
                <td><code>CD Release Gate</code></td>
                <td>No Linked Release / Deployment Stage</td>
                <td><span class="badge badge-canceled">N/A</span></td>
              </tr>
            `}
          </tbody>
        </table>
      </div>
    `;
  },

  renderRunLogsHtml(run) {
    if (run._telemetryLoading && !run._telemetryLoaded) {
      return `<div class="blade-section"><p class="text-muted" style="font-size:13px;">Retrieving genuine execution logs from Azure DevOps Build Logs API...</p></div>`;
    }
    const fetchedLogs = run._fetchedLogs || [];
    const logEntries = run._logEntries || [];
    if (run._telemetryError) {
      return `<div class="blade-section"><p class="text-muted" style="font-size:13px;">Unable to retrieve build logs: ${this.escapeHtml(run._telemetryError)}</p></div>`;
    }
    if (fetchedLogs.length === 0) {
      return `
        <div class="blade-section">
          <div class="blade-section-title">Build Execution Logs</div>
          <p class="text-muted" style="font-size:13px;">
            No execution logs are available from Azure DevOps for Build #${this.escapeHtml(run.id)} (${logEntries.length} log stream(s) indexed). Ensure Build (Read) permission is granted and logs have not expired.
          </p>
        </div>
      `;
    }

    const logContent = fetchedLogs.map(fl => {
      const safeLines = (fl.lines || []).map(line => {
        const redacted = window.AzdoSecurity ? window.AzdoSecurity.redactText(line) : line;
        return this.escapeHtml(redacted);
      }).join('\n');
      return `<div style="margin-bottom:8px; font-size:11px; color:#94a3b8;">--- Log Stream #${this.escapeHtml(fl.id)} (tail) ---</div>${safeLines}`;
    }).join('\n\n');

    return `
      <div class="blade-section">
        <div class="blade-section-title">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="4 17 10 11 4 5"></polyline><line x1="12" y1="19" x2="20" y2="19"></line></svg>
          Genuine Azure DevOps Execution Logs (${logEntries.length} stream(s))
        </div>
        <div class="log-console-wrapper">
          <div class="log-console-header">
            <span>Agent: ${this.escapeHtml(run.agentPool)}</span>
            <span>Build: ${this.escapeHtml(run.buildNumber)}</span>
            ${run.hasRelease ? `<span>Release: ${this.escapeHtml(run.releaseName)}</span>` : ''}
          </div>
          <pre class="log-console-content">${logContent}</pre>
        </div>
      </div>
    `;
  },

  openRunBlade(runIdx) {
    const run = this.runs[runIdx];
    if (!run) return;

    window.BladeController.openBlade({
      title: `${run.name} #${run.buildNumber}`,
      subtitle: run.hasRelease ? `End-to-End Build & ${run.releaseName} Telemetry` : `CI/CD Build Pipeline Telemetry`,
      breadcrumbProject: this.currentProject,
      breadcrumbResource: `Pipelines > ${run.buildNumber}`,
      adoUrl: run.hasRelease && run.releaseUrl ? run.releaseUrl : run.url,
      rawData: { build: run.rawObject, release: run.hasRelease ? { releaseName: run.releaseName, environments: run.environments } : null },
      iconSvg: `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <polygon points="5 3 19 12 5 21 5 3"></polygon>
        </svg>
      `,
      renderers: {
        overview: () => `
          <div class="blade-section">
            <div class="blade-section-title">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 14 14"></polyline></svg>
              Build & Release Summary
            </div>
            <div class="blade-kv-grid">
              <div class="blade-kv-item">
                <span class="blade-kv-label">PIPELINE NAME</span>
                <span class="blade-kv-value">${this.escapeHtml(run.name)}</span>
              </div>
              <div class="blade-kv-item">
                <span class="blade-kv-label">OVERALL CI/CD STATE</span>
                <span class="blade-kv-value">${this.getCicdBadge(run.overallCicdState, run.overallStatusLabel)}</span>
              </div>
              <div class="blade-kv-item">
                <span class="blade-kv-label">BUILD RESULT</span>
                <span class="blade-kv-value">${this.getBuildBadge(run.buildResult)}</span>
              </div>
              <div class="blade-kv-item">
                <span class="blade-kv-label">TARGET BRANCH</span>
                <span class="blade-kv-value"><code>${this.escapeHtml(run.branch)}</code></span>
              </div>
              <div class="blade-kv-item">
                <span class="blade-kv-label">TRIGGERED BY</span>
                <span class="blade-kv-value">${this.escapeHtml(run.author)} ${run.authorEmail ? '(' + this.escapeHtml(run.authorEmail) + ')' : ''}</span>
              </div>
              <div class="blade-kv-item">
                <span class="blade-kv-label">AGENT HOST POOL</span>
                <span class="blade-kv-value">${this.escapeHtml(run.agentPool)}</span>
              </div>
              <div class="blade-kv-item">
                <span class="blade-kv-label">SOURCE COMMIT / SHA</span>
                <span class="blade-kv-value"><code>${this.escapeHtml(run.sourceVersion)}</code></span>
              </div>
              <div class="blade-kv-item">
                <span class="blade-kv-label">BUILD FINISH TIME</span>
                <span class="blade-kv-value">${this.escapeHtml(run.buildFinishTime)}</span>
              </div>
              <div class="blade-kv-item">
                <span class="blade-kv-label">DEPLOYMENT FINISH TIME</span>
                <span class="blade-kv-value">${this.escapeHtml(run.deployFinishTime)}</span>
              </div>
            </div>
          </div>

          ${run.hasRelease ? `
            <div class="blade-section">
              <div class="blade-section-title">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>
                Linked Release Deployment (${this.escapeHtml(run.releaseName)})
              </div>
              <div class="blade-kv-grid" style="margin-bottom:12px;">
                <div class="blade-kv-item">
                  <span class="blade-kv-label">RELEASE PIPELINE</span>
                  <span class="blade-kv-value">${this.escapeHtml(run.releaseDefName)}</span>
                </div>
                <div class="blade-kv-item">
                  <span class="blade-kv-label">RELEASE INSTANCE</span>
                  <span class="blade-kv-value"><strong>${this.escapeHtml(run.releaseName)}</strong></span>
                </div>
              </div>
              <div style="background:var(--azure-surface-alt); padding:12px; border-radius:var(--radius-md); border:1px solid var(--azure-border);">
                <span class="blade-kv-label" style="margin-bottom:6px; display:block;">TARGET ENVIRONMENT GATES</span>
                <div style="display:flex; flex-direction:column; gap:8px;">
                  ${run.environments.map(e => `
                    <div style="display:flex; justify-content:space-between; align-items:center;">
                      <span style="font-size:13px; font-weight:600; color:var(--text-main);">🌐 ${this.escapeHtml(e.name)}</span>
                      <span class="badge ${e.status === 'succeeded' ? 'badge-succeeded' : (e.status === 'failed' ? 'badge-failed' : (e.status === 'inProgress' ? 'badge-inprogress' : 'badge-canceled'))}">
                        ${this.escapeHtml(e.rawStatus)}
                      </span>
                    </div>
                  `).join('')}
                </div>
              </div>
            </div>
          ` : `
            <div class="blade-section">
              <div class="blade-section-title">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="2" width="20" height="8" rx="2" ry="2"></rect><rect x="2" y="14" width="20" height="8" rx="2" ry="2"></rect></svg>
                Infrastructure &amp; Runtime Scope
              </div>
              <p style="font-size:12.5px; color:var(--text-secondary); line-height: 1.5;">
                Standalone CI build provisioned on <strong>${this.escapeHtml(run.agentPool)}</strong> (no downstream release/deployment stage linked).
              </p>
            </div>
          `}
        `,
        stages: () => this.renderRunStagesHtml(run),
        logs: () => this.renderRunLogsHtml(run)
      }
    });

    if (!run._telemetryLoaded && !run._telemetryLoading) {
      this.fetchGenuineBuildTelemetry(run).then(() => {
        const activeTab = window.BladeController?.activeTab;
        if (activeTab === 'stages' || activeTab === 'logs') {
          window.BladeController.switchTab(activeTab);
        }
      });
    }
  }
};
