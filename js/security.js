// Azure DevOps Intelligence Hub - Security, Sanitization, Auth & Session Core
(function (global) {
  'use strict';

  const SENSITIVE_KEY_RE = /^(password|passwd|pwd|secret|clientsecret|serviceprincipalkey|apitoken|accesstoken|refreshtoken|idtoken|pat|personalaccesstoken|privatekey|certificate|cert|sas|sastoken|connectionstring|sharedaccesskey|authkey|token|credentials?)$/i;
  const SENSITIVE_SUBSTR_RE = /(secret|password|passwd|privatekey|connectionstring|sastoken|clientsecret|serviceprincipalkey|accesstoken|refreshtoken|apitoken|sharedkey)/i;
  const SAFE_AUTH_PARAM_KEYS = new Set([
    'tenantid',
    'serviceprincipalid',
    'authenticationtype',
    'scope',
    'workloadidentityfederationissuer',
    'workloadidentityfederationsubject',
    'url',
    'clusterid',
    'registrytype',
    'registryid',
    'loginserver'
  ]);

  const AZDO_ENTRA_SCOPE = '499b84ac-1321-427f-aa17-267ca6975798/.default';

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
      .replace(/`/g, '&#96;');
  }

  function sanitizeUrl(url, fallback = '#', allowRelative = false) {
    if (url === null || url === undefined) return fallback;
    const raw = String(url).trim();
    if (!raw) return fallback;
    // Strip control chars and whitespace tricks used to evade scheme checks
    const cleaned = raw.replace(/[\u0000-\u001F\u007F]/g, '');
    if (allowRelative && (cleaned.startsWith('/') || cleaned.startsWith('./') || cleaned.startsWith('assets/'))) {
      if (cleaned.startsWith('//')) return fallback;
      return cleaned;
    }
    try {
      const parsed = new URL(cleaned, 'https://dev.azure.com');
      // Reject relative URLs unless allowRelative is true
      if (!/^https?:\/\//i.test(cleaned)) {
        return fallback;
      }
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.href;
      }
      return fallback;
    } catch (_) {
      return fallback;
    }
  }

  function sanitizeOrgSlug(raw) {
    if (!raw) return '';
    let val = String(raw).trim();
    val = val
      .replace(/^https?:\/\//i, '')
      .replace(/^dev\.azure\.com\//i, '')
      .replace(/\.visualstudio\.com.*$/i, '')
      .split('/')[0]
      .split('?')[0]
      .split('#')[0]
      .trim();
    if (!val) return '';
    if (!/^[a-zA-Z0-9][a-zA-Z0-9-]{0,63}$/.test(val)) {
      return '';
    }
    return val;
  }

  function isValidOrgSlug(raw) {
    return Boolean(sanitizeOrgSlug(raw));
  }

  function sanitizeCsvCell(val) {
    if (val === undefined || val === null) return '';
    let s = String(val);
    // Neutralize CWE-1236 spreadsheet formula injection while preserving plain signed numbers
    const trimmed = s.replace(/^[\u0000-\u0020]+/, '');
    const isPlainNumber = /^-?\d+(\.\d+)?$/.test(trimmed);
    if (!isPlainNumber && /^[=+\-@\t\r]/.test(s)) {
      s = "'" + s;
    } else if (!isPlainNumber && /^[=+\-@]/.test(trimmed)) {
      s = "'" + s;
    }
    return s;
  }

  function redactText(input) {
    if (input === null || input === undefined) return '';
    let s = String(input);
    // Redact Authorization headers
    s = s.replace(/\b(Basic|Bearer)\s+[A-Za-z0-9\-._~+/]+=*/gi, '$1 [REDACTED]');
    // Redact JWT tokens
    s = s.replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}\b/g, '[REDACTED_JWT]');
    // Redact common key=value secret patterns
    s = s.replace(/\b(pat|token|secret|password|apikey|api_key|client_secret|sas)\s*[:=]\s*["']?([^\s"';,&]+)["']?/gi, '$1=[REDACTED]');
    return s;
  }

  function redactSensitiveObject(value, depth = 0) {
    if (depth > 8) return '[MAX_DEPTH]';
    if (value === null || value === undefined) return value;
    if (typeof value === 'string') return redactText(value);
    if (typeof value !== 'object') return value;
    if (Array.isArray(value)) {
      return value.map(item => redactSensitiveObject(item, depth + 1));
    }

    const out = {};
    for (const [k, v] of Object.entries(value)) {
      const lowerKey = k.toLowerCase();
      if (SENSITIVE_KEY_RE.test(lowerKey) || (SENSITIVE_SUBSTR_RE.test(lowerKey) && !SAFE_AUTH_PARAM_KEYS.has(lowerKey))) {
        out[k] = v ? '[REDACTED]' : v;
      } else if (lowerKey === 'parameters' && v && typeof v === 'object' && !Array.isArray(v)) {
        const redactedParams = {};
        for (const [pk, pv] of Object.entries(v)) {
          const pLower = pk.toLowerCase();
          if (SAFE_AUTH_PARAM_KEYS.has(pLower) && typeof pv !== 'object') {
            redactedParams[pk] = redactText(pv);
          } else {
            redactedParams[pk] = pv ? '[REDACTED]' : pv;
          }
        }
        out[k] = redactedParams;
      } else {
        out[k] = redactSensitiveObject(v, depth + 1);
      }
    }
    return out;
  }

  function generateSessionId() {
    try {
      if (global.crypto && typeof global.crypto.randomUUID === 'function') {
        return global.crypto.randomUUID();
      }
      if (global.crypto && typeof global.crypto.getRandomValues === 'function') {
        const bytes = new Uint8Array(16);
        global.crypto.getRandomValues(bytes);
        return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
      }
    } catch (_) { }
    return 'sess-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  // Private closure-backed auth session manager (secrets never touch localStorage/sessionStorage/window)
  function createAuthManager() {
    let secretToken = '';
    let authType = 'pat'; // 'pat' | 'bearer' | 'sdk'
    let orgName = '';
    let sessionId = '';
    let lastActivityAt = 0;
    let idleTimeoutMs = 30 * 60 * 1000; // 30 minutes
    const activeControllers = new Set();
    const auditLog = [];
    let onExpireCallback = null;
    let onClearCallback = null;

    // Immediately scrub any legacy plaintext PAT entries from persistent browser storage
    function scrubLegacyPersistentSecrets() {
      try {
        if (global.localStorage) {
          global.localStorage.removeItem('ado_pat');
          global.localStorage.removeItem('ado_saved');
        }
      } catch (_) { }
      try {
        if (global.sessionStorage) {
          global.sessionStorage.removeItem('ado_pat');
          global.sessionStorage.removeItem('ado_token');
        }
      } catch (_) { }
    }

    scrubLegacyPersistentSecrets();

    function recordAudit(event, detail = '', level = 'info') {
      const entry = {
        timestamp: new Date().toISOString(),
        sessionId: sessionId || 'anonymous',
        level,
        event: String(event || ''),
        detail: redactText(detail)
      };
      auditLog.push(entry);
      if (auditLog.length > 500) {
        auditLog.shift();
      }
      return entry;
    }

    function isExpired() {
      if (!secretToken || !lastActivityAt) return false;
      return (Date.now() - lastActivityAt) > idleTimeoutMs;
    }

    function touch() {
      if (secretToken) {
        lastActivityAt = Date.now();
      }
    }

    function registerAbortController() {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      if (controller) {
        activeControllers.add(controller);
      }
      return controller;
    }

    function releaseAbortController(controller) {
      if (controller) {
        activeControllers.delete(controller);
      }
    }

    function abortAllRequests() {
      activeControllers.forEach(c => {
        try { c.abort(); } catch (_) { }
      });
      activeControllers.clear();
    }

    function clearSession(reason = 'manual_logout') {
      abortAllRequests();
      const prevOrg = orgName;
      secretToken = '';
      authType = 'pat';
      orgName = '';
      lastActivityAt = 0;
      scrubLegacyPersistentSecrets();
      recordAudit('session_cleared', `Reason: ${reason}${prevOrg ? ', Org: ' + prevOrg : ''}`, 'info');
      sessionId = '';
      if (typeof onClearCallback === 'function') {
        try { onClearCallback(reason); } catch (_) { }
      }
    }

    function setSession(opts = {}) {
      const cleanOrg = sanitizeOrgSlug(opts.org);
      const token = String(opts.token || '').trim();
      const mode = opts.authType === 'bearer' || opts.authType === 'sdk' ? opts.authType : 'pat';

      if (!cleanOrg) {
        throw new Error('Invalid Azure DevOps organization name. Only alphanumeric characters and hyphens are allowed.');
      }
      if (!token) {
        throw new Error('Authentication credential is required.');
      }

      abortAllRequests();
      secretToken = token;
      authType = mode;
      orgName = cleanOrg;
      sessionId = generateSessionId();
      lastActivityAt = Date.now();
      scrubLegacyPersistentSecrets();
      recordAudit('session_started', `Org: ${cleanOrg}, AuthMode: ${mode}`, 'info');
      return getSessionInfo();
    }

    function getAuthHeader() {
      if (!secretToken) return '';
      if (isExpired()) {
        recordAudit('session_expired', `Idle timeout exceeded for org ${orgName}`, 'warn');
        clearSession('idle_timeout');
        if (typeof onExpireCallback === 'function') {
          try { onExpireCallback(); } catch (_) { }
        }
        return '';
      }
      touch();
      if (authType === 'bearer' || authType === 'sdk') {
        return 'Bearer ' + secretToken;
      }
      // Encode UTF-8 PAT safely to Base64
      try {
        const bytes = new TextEncoder().encode(':' + secretToken);
        let bin = '';
        bytes.forEach(b => { bin += String.fromCharCode(b); });
        return 'Basic ' + btoa(bin);
      } catch (_) {
        return 'Basic ' + btoa(':' + secretToken);
      }
    }

    function isAuthenticated() {
      if (!secretToken) return false;
      if (isExpired()) {
        clearSession('idle_timeout');
        return false;
      }
      return true;
    }

    function getSessionInfo() {
      return {
        authenticated: isAuthenticated(),
        authType,
        org: orgName,
        sessionId,
        lastActivityAt,
        idleTimeoutMs
      };
    }

    function setIdleTimeoutMs(ms) {
      const parsed = Number(ms);
      if (Number.isFinite(parsed) && parsed >= 60 * 1000) {
        idleTimeoutMs = parsed;
      }
    }

    function onSessionExpire(fn) {
      onExpireCallback = fn;
    }

    function onSessionClear(fn) {
      onClearCallback = fn;
    }

    function getAuditLog() {
      return auditLog.slice();
    }

    // Detects Azure DevOps Extension SDK host (VSS or modern azure-devops-extension-sdk)
    async function tryExtensionHostAuth() {
      // 1. Modern azure-devops-extension-sdk (window.SDK)
      if (global.SDK && typeof global.SDK.ready === 'function') {
        await global.SDK.ready();
        const token = typeof global.SDK.getAccessToken === 'function' ? await global.SDK.getAccessToken() : '';
        const host = typeof global.SDK.getHost === 'function' ? global.SDK.getHost() : null;
        const org = sanitizeOrgSlug(host?.name || '');
        if (token && org) {
          setSession({ org, token, authType: 'sdk' });
          return { mode: 'sdk', org, host };
        }
      }
      // 2. Legacy VSS.SDK.js (window.VSS)
      if (global.VSS && typeof global.VSS.getAccessToken === 'function') {
        const tokenObj = await new Promise((resolve, reject) => {
          try {
            global.VSS.ready(() => {
              global.VSS.getAccessToken().then(resolve, reject);
            });
          } catch (e) { reject(e); }
        });
        const ctx = typeof global.VSS.getWebContext === 'function' ? global.VSS.getWebContext() : null;
        const org = sanitizeOrgSlug(ctx?.account?.name || ctx?.collection?.name || '');
        const token = tokenObj?.token || '';
        if (token && org) {
          setSession({ org, token, authType: 'sdk' });
          return { mode: 'sdk', org, webContext: ctx };
        }
      }
      return null;
    }

    // Builds an OAuth 2.0 PKCE authorization URL for Microsoft Entra ID (standalone SPA without backend)
    async function buildEntraPkceAuthRequest({ tenantId = 'organizations', clientId, redirectUri }) {
      if (!clientId) throw new Error('Microsoft Entra ID Client (Application) ID is required.');
      const verifierBytes = new Uint8Array(32);
      global.crypto.getRandomValues(verifierBytes);
      const base64Url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)))
        .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      const verifier = base64Url(verifierBytes);
      const digest = await global.crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
      const challenge = base64Url(digest);
      const state = generateSessionId();

      const params = new URLSearchParams({
        client_id: clientId,
        response_type: 'code',
        redirect_uri: redirectUri || (global.location.origin + global.location.pathname),
        response_mode: 'query',
        scope: AZDO_ENTRA_SCOPE,
        state,
        code_challenge: challenge,
        code_challenge_method: 'S256'
      });

      return {
        authorizeUrl: `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/authorize?${params.toString()}`,
        codeVerifier: verifier,
        state
      };
    }

    return {
      setSession,
      getAuthHeader,
      isAuthenticated,
      getSessionInfo,
      getOrg: () => orgName,
      getAuthType: () => authType,
      touch,
      setIdleTimeoutMs,
      onSessionExpire,
      onSessionClear,
      registerAbortController,
      releaseAbortController,
      abortAllRequests,
      clearSession,
      scrubLegacyPersistentSecrets,
      recordAudit,
      getAuditLog,
      tryExtensionHostAuth,
      buildEntraPkceAuthRequest
    };
  }

  // Tracks genuine App launches (visits) and Azure DevOps REST API service hits per project & service without storing secrets.
  function createServiceHitTracker() {
    const STORAGE_KEY = 'azdo_app_service_hits_v1';
    const AZDO_HOST_RE = /^https:\/\/(dev|vsrm\.dev|vssps\.dev|advsec\.dev)\.azure\.com\//i;
    const listeners = new Set();

    let sessionAppVisits = 0;
    let sessionApiHits = 0;
    let sessionCacheHits = 0;
    let sessionStartedAt = new Date().toISOString();
    let enterpriseFetchDepth = 0;
    let activeProjectContext = '';
    const sessionByProject = {};
    const sessionByService = {};

    function setActiveProject(project) {
      activeProjectContext = String(project || '').trim();
    }

    function classifyServiceFromUrl(urlStr = '') {
      const lower = String(urlStr || '').toLowerCase();
      if (lower.includes('vsrm.dev.azure.com') || lower.includes('/_apis/release/')) return 'Release Management';
      if (lower.includes('advsec.dev.azure.com') || lower.includes('/_apis/alert/')) return 'Advanced Security';
      if (lower.includes('vssps.dev.azure.com') || lower.includes('/_apis/graph/') || lower.includes('/_apis/securitynamespaces') || lower.includes('/_apis/accesscontrollists')) return 'Security & Identities';
      if (lower.includes('/_apis/build/') || lower.includes('/_apis/pipelines/')) return 'Pipelines & Builds';
      if (lower.includes('/_apis/git/') || lower.includes('/_apis/policy/')) return 'Repositories & Git';
      if (lower.includes('/_apis/wit/') || lower.includes('/_apis/work/')) return 'Boards & Work Items';
      if (lower.includes('/_apis/distributedtask/')) return 'Agent Pools & Infra';
      if (lower.includes('/_apis/serviceendpoint/')) return 'Service Connections';
      return 'Core & Org APIs';
    }

    function inferProjectFromUrl(urlStr = '', projectHint = '') {
      const explicit = String(projectHint || '').trim();
      if (explicit && explicit !== '*') return explicit;
      try {
        const u = new URL(urlStr);
        const segs = u.pathname.split('/').filter(Boolean);
        // Path shape: /{org}/{project}/_apis/... OR /{org}/_apis/...
        if (segs.length >= 3 && !segs[1].startsWith('_apis') && segs[2].startsWith('_apis')) {
          return decodeURIComponent(segs[1]);
        }
        if (segs.length >= 4 && !segs[1].startsWith('_apis') && segs[3].startsWith('_apis')) {
          return decodeURIComponent(segs[1]);
        }
      } catch (_) { }
      return activeProjectContext || 'Organization / Core';
    }

    function loadPersisted() {
      try {
        const raw = global.localStorage?.getItem(STORAGE_KEY);
        if (!raw) return { appVisits: 0, totalApiHits: 0, lastHitAt: null, byProject: {}, byService: {} };
        const parsed = JSON.parse(raw);
        return {
          appVisits: Math.max(0, Number(parsed.appVisits) || 0),
          totalApiHits: Math.max(0, Number(parsed.totalApiHits) || 0),
          lastHitAt: parsed.lastHitAt || null,
          byProject: (parsed.byProject && typeof parsed.byProject === 'object') ? parsed.byProject : {},
          byService: (parsed.byService && typeof parsed.byService === 'object') ? parsed.byService : {}
        };
      } catch (_) {
        return { appVisits: 0, totalApiHits: 0, lastHitAt: null, byProject: {}, byService: {} };
      }
    }

    function savePersisted(state) {
      try {
        global.localStorage?.setItem(STORAGE_KEY, JSON.stringify({
          appVisits: state.appVisits,
          totalApiHits: state.totalApiHits,
          lastHitAt: state.lastHitAt,
          byProject: state.byProject,
          byService: state.byService
        }));
      } catch (_) { }
    }

    function ensureProjectBucket(map, projName) {
      if (!map[projName] || typeof map[projName] !== 'object') {
        map[projName] = { totalHits: 0, cacheHits: 0, services: {}, lastHitAt: null };
      }
      if (!map[projName].services || typeof map[projName].services !== 'object') {
        map[projName].services = {};
      }
      return map[projName];
    }

    function notify() {
      const snap = getStats();
      listeners.forEach(fn => {
        try { fn(snap); } catch (_) { }
      });
    }

    function recordAppVisit() {
      const persisted = loadPersisted();
      persisted.appVisits += 1;
      persisted.lastHitAt = new Date().toISOString();
      sessionAppVisits += 1;
      savePersisted(persisted);
      notify();
      return getStats();
    }

    function recordApiHit(url = '', projectHint = '') {
      const nowIso = new Date().toISOString();
      const service = classifyServiceFromUrl(url);
      const project = inferProjectFromUrl(url, projectHint);

      const persisted = loadPersisted();
      persisted.totalApiHits += 1;
      persisted.lastHitAt = nowIso;
      persisted.byService[service] = (Number(persisted.byService[service]) || 0) + 1;
      const pBucket = ensureProjectBucket(persisted.byProject, project);
      pBucket.totalHits += 1;
      pBucket.lastHitAt = nowIso;
      pBucket.services[service] = (Number(pBucket.services[service]) || 0) + 1;

      sessionApiHits += 1;
      sessionByService[service] = (sessionByService[service] || 0) + 1;
      const sBucket = ensureProjectBucket(sessionByProject, project);
      sBucket.totalHits += 1;
      sBucket.lastHitAt = nowIso;
      sBucket.services[service] = (sBucket.services[service] || 0) + 1;

      savePersisted(persisted);
      notify();
      return getStats();
    }

    function recordCacheHit(url = '', projectHint = '') {
      const service = classifyServiceFromUrl(url);
      const project = inferProjectFromUrl(url, projectHint);
      sessionCacheHits += 1;
      const sBucket = ensureProjectBucket(sessionByProject, project);
      sBucket.cacheHits += 1;

      const persisted = loadPersisted();
      const pBucket = ensureProjectBucket(persisted.byProject, project);
      pBucket.cacheHits += 1;
      if (!pBucket.services[service]) pBucket.services[service] = 0;
      savePersisted(persisted);

      notify();
      return getStats();
    }

    function enterEnterpriseFetch() { enterpriseFetchDepth++; }
    function leaveEnterpriseFetch() { enterpriseFetchDepth = Math.max(0, enterpriseFetchDepth - 1); }

    function installFetchObserver() {
      if (typeof global.fetch !== 'function' || global.fetch.__azdoHitObserved) return;
      const nativeOrPrevFetch = global.fetch.bind(global);
      const observedFetch = function (input, init) {
        const urlStr = typeof input === 'string' ? input : (input && input.url ? input.url : '');
        if (enterpriseFetchDepth === 0 && AZDO_HOST_RE.test(urlStr)) {
          recordApiHit(urlStr);
        }
        return nativeOrPrevFetch(input, init);
      };
      observedFetch.__azdoHitObserved = true;
      global.fetch = observedFetch;
    }

    function getProjectBreakdown(projectName = '') {
      const persisted = loadPersisted();
      const target = String(projectName || '').trim();
      const useAll = !target || target === '__ALL__';

      let totalHits = 0;
      let cacheHits = 0;
      let sessionHits = 0;
      let lastHitAt = persisted.lastHitAt;
      const svcMap = {};
      const sessSvcMap = {};

      if (useAll) {
        Object.keys(persisted.byProject).forEach(pKey => {
          const pb = persisted.byProject[pKey];
          totalHits += Number(pb.totalHits) || 0;
          cacheHits += Number(pb.cacheHits) || 0;
          Object.entries(pb.services || {}).forEach(([s, c]) => {
            svcMap[s] = (svcMap[s] || 0) + (Number(c) || 0);
          });
        });
        Object.keys(sessionByProject).forEach(pKey => {
          const sb = sessionByProject[pKey];
          sessionHits += Number(sb.totalHits) || 0;
          Object.entries(sb.services || {}).forEach(([s, c]) => {
            sessSvcMap[s] = (sessSvcMap[s] || 0) + (Number(c) || 0);
          });
        });
      } else {
        const pb = persisted.byProject[target] || { totalHits: 0, cacheHits: 0, services: {}, lastHitAt: null };
        const sb = sessionByProject[target] || { totalHits: 0, cacheHits: 0, services: {}, lastHitAt: null };
        totalHits = Number(pb.totalHits) || 0;
        cacheHits = Number(pb.cacheHits) || 0;
        sessionHits = Number(sb.totalHits) || 0;
        lastHitAt = pb.lastHitAt || sb.lastHitAt || null;
        Object.entries(pb.services || {}).forEach(([s, c]) => { svcMap[s] = Number(c) || 0; });
        Object.entries(sb.services || {}).forEach(([s, c]) => { sessSvcMap[s] = Number(c) || 0; });
      }

      const services = Object.keys(svcMap)
        .map(name => ({
          name,
          hits: svcMap[name] || 0,
          sessionHits: sessSvcMap[name] || 0,
          sharePct: totalHits > 0 ? Math.round(((svcMap[name] || 0) / totalHits) * 1000) / 10 : 0
        }))
        .sort((a, b) => b.hits - a.hits || a.name.localeCompare(b.name));

      const projectsSummary = Object.keys(persisted.byProject).map(pName => {
        const pb = persisted.byProject[pName];
        const sb = sessionByProject[pName] || { totalHits: 0, cacheHits: 0, services: {} };
        const topEntry = Object.entries(pb.services || {}).sort((a, b) => b[1] - a[1])[0];
        return {
          project: pName,
          totalHits: Number(pb.totalHits) || 0,
          sessionHits: Number(sb.totalHits) || 0,
          cacheHits: Number(pb.cacheHits) || 0,
          topService: topEntry ? `${topEntry[0]} (${topEntry[1]})` : '—',
          serviceCount: Object.keys(pb.services || {}).filter(k => (pb.services[k] || 0) > 0).length,
          lastHitAt: pb.lastHitAt
        };
      }).sort((a, b) => b.totalHits - a.totalHits);

      return {
        scope: useAll ? 'All Visited Projects' : target,
        appVisits: persisted.appVisits,
        totalHits,
        sessionHits,
        cacheHits,
        lastHitAt,
        services,
        projectsSummary
      };
    }

    function getStats() {
      const persisted = loadPersisted();
      return {
        appVisits: persisted.appVisits,
        totalApiHits: persisted.totalApiHits,
        lastHitAt: persisted.lastHitAt,
        sessionAppVisits,
        sessionApiHits,
        sessionCacheHits,
        sessionStartedAt,
        byProject: persisted.byProject,
        byService: persisted.byService,
        sessionByProject,
        sessionByService
      };
    }

    function resetStats() {
      sessionAppVisits = 0;
      sessionApiHits = 0;
      sessionCacheHits = 0;
      Object.keys(sessionByProject).forEach(k => delete sessionByProject[k]);
      Object.keys(sessionByService).forEach(k => delete sessionByService[k]);
      savePersisted({ appVisits: 0, totalApiHits: 0, lastHitAt: null, byProject: {}, byService: {} });
      notify();
    }

    function onChange(fn) {
      if (typeof fn === 'function') listeners.add(fn);
      return () => listeners.delete(fn);
    }

    return {
      STORAGE_KEY,
      setActiveProject,
      classifyServiceFromUrl,
      inferProjectFromUrl,
      recordAppVisit,
      recordApiHit,
      recordCacheHit,
      enterEnterpriseFetch,
      leaveEnterpriseFetch,
      installFetchObserver,
      getProjectBreakdown,
      getStats,
      resetStats,
      onChange
    };
  }

  const ServiceHitTracker = createServiceHitTracker();

  const AuthManager = createAuthManager();

  // Enterprise API Client: org/project-isolated caching, 429 Retry-After backoff,
  // x-ms-continuationtoken pagination, bounded concurrency, and redacted telemetry.
  function createEnterpriseClient(authMgr) {
    const config = {
      maxConcurrency: 6,
      cacheTtlMs: 60 * 1000,
      maxRetries: 3,
      baseBackoffMs: 250,
      maxBackoffMs: 10000,
      maxContinuationPages: 25
    };

    const cache = new Map();
    const waitQueue = [];
    let inFlight = 0;

    const telemetry = {
      totalRequests: 0,
      cacheHits: 0,
      cacheMisses: 0,
      throttled429Count: 0,
      retryCount: 0,
      errorCount: 0,
      totalLatencyMs: 0,
      recentErrors: []
    };

    function configure(partial = {}) {
      if (typeof partial.maxConcurrency === 'number' && partial.maxConcurrency >= 1) {
        config.maxConcurrency = Math.min(20, Math.floor(partial.maxConcurrency));
      }
      if (typeof partial.cacheTtlMs === 'number' && partial.cacheTtlMs >= 0) {
        config.cacheTtlMs = partial.cacheTtlMs;
      }
      if (typeof partial.maxRetries === 'number' && partial.maxRetries >= 0) {
        config.maxRetries = Math.min(6, Math.floor(partial.maxRetries));
      }
      if (typeof partial.baseBackoffMs === 'number' && partial.baseBackoffMs >= 0) {
        config.baseBackoffMs = partial.baseBackoffMs;
      }
      if (typeof partial.maxBackoffMs === 'number' && partial.maxBackoffMs >= 0) {
        config.maxBackoffMs = partial.maxBackoffMs;
      }
      if (typeof partial.maxContinuationPages === 'number' && partial.maxContinuationPages >= 1) {
        config.maxContinuationPages = partial.maxContinuationPages;
      }
      return { ...config };
    }

    async function acquireSlot() {
      if (inFlight < config.maxConcurrency) {
        inFlight++;
        return;
      }
      await new Promise(resolve => waitQueue.push(resolve));
      inFlight++;
    }

    function releaseSlot() {
      inFlight = Math.max(0, inFlight - 1);
      const next = waitQueue.shift();
      if (next) next();
    }

    function buildCacheKey({ org, project, userId, method, url }) {
      const safeOrg = sanitizeOrgSlug(org || authMgr.getOrg() || '') || 'unknown-org';
      const safeProj = String(project || '*').trim() || '*';
      const safeUser = String(userId || 'anon').trim() || 'anon';
      const m = String(method || 'GET').toUpperCase();
      return `${safeOrg}::${safeProj}::${safeUser}::${m}::${url}`;
    }

    function invalidateCache(org = null, project = null) {
      if (!org) {
        cache.clear();
        return;
      }
      const safeOrg = sanitizeOrgSlug(org) || String(org);
      for (const key of cache.keys()) {
        if (!key.startsWith(`${safeOrg}::`)) continue;
        if (project && !key.startsWith(`${safeOrg}::${project}::`)) continue;
        cache.delete(key);
      }
    }

    function parseRetryAfterMs(headerVal, attempt) {
      if (headerVal) {
        const secs = Number(headerVal);
        if (!Number.isNaN(secs) && secs >= 0) {
          return Math.min(config.maxBackoffMs, secs * 1000);
        }
        const dt = Date.parse(headerVal);
        if (!Number.isNaN(dt)) {
          return Math.min(config.maxBackoffMs, Math.max(0, dt - Date.now()));
        }
      }
      const exp = config.baseBackoffMs * Math.pow(2, attempt);
      const jitter = Math.floor(Math.random() * 50);
      return Math.min(config.maxBackoffMs, exp + jitter);
    }

    function delay(ms) {
      if (ms <= 0) return Promise.resolve();
      return new Promise(resolve => setTimeout(resolve, ms));
    }

    function recordError(url, message) {
      telemetry.errorCount++;
      telemetry.recentErrors.push({
        ts: new Date().toISOString(),
        url: redactText(String(url || '').split('?')[0]),
        message: redactText(message)
      });
      if (telemetry.recentErrors.length > 25) telemetry.recentErrors.shift();
    }

    async function fetchJson(url, options = {}) {
      const method = String(options.method || 'GET').toUpperCase();
      const org = sanitizeOrgSlug(options.org || authMgr.getOrg() || '');
      const project = options.project || '*';
      const userId = options.userId || 'active';
      const allowCache = method === 'GET' && options.useCache !== false && !options.bypassCache && config.cacheTtlMs > 0;
      const key = buildCacheKey({ org, project, userId, method, url });

      if (allowCache && cache.has(key)) {
        const entry = cache.get(key);
        if (entry.expiresAt > Date.now()) {
          telemetry.cacheHits++;
          ServiceHitTracker.recordCacheHit(url, project);
          return options.includeHeaders ? { data: entry.data, headers: entry.headers } : entry.data;
        }
        cache.delete(key);
      }

      if (allowCache) telemetry.cacheMisses++;

      const maxRetries = typeof options.maxRetries === 'number' ? options.maxRetries : config.maxRetries;
      const authHeader = options.headers?.Authorization || authMgr.getAuthHeader();
      if (!authHeader) {
        throw new Error('Authentication session is missing or expired.');
      }

      await acquireSlot();
      const controller = authMgr.registerAbortController();
      const started = Date.now();
      try {
        let attempt = 0;
        while (true) {
          telemetry.totalRequests++;
          ServiceHitTracker.recordApiHit(url, project);
          const fetchOpts = {
            method,
            headers: {
              'Authorization': authHeader,
              'Accept': 'application/json',
              ...(options.body ? { 'Content-Type': 'application/json' } : {}),
              ...(options.headers || {})
            },
            signal: controller ? controller.signal : undefined,
            ...(options.body ? { body: options.body } : {})
          };

          ServiceHitTracker.enterEnterpriseFetch();
          let res;
          try {
            res = await fetch(url, fetchOpts);
          } finally {
            ServiceHitTracker.leaveEnterpriseFetch();
          }

          if (res.status === 203 || res.status === 401) {
            throw new Error('HTTP 401/203: Authentication failed or session expired.');
          }

          if (res.status === 429 || (res.status >= 502 && res.status <= 504)) {
            if (res.status === 429) telemetry.throttled429Count++;
            if (attempt < maxRetries) {
              const retryAfter = res.headers?.get('Retry-After') || res.headers?.get('retry-after');
              const waitMs = parseRetryAfterMs(retryAfter, attempt);
              telemetry.retryCount++;
              authMgr.recordAudit('api_retry', { status: res.status, attempt: attempt + 1, waitMs });
              attempt++;
              await delay(waitMs);
              continue;
            }
          }

          if (!res.ok) {
            const err = new Error(`HTTP ${res.status}: ${res.statusText}`);
            recordError(url, err.message);
            throw err;
          }

          const ct = (res.headers?.get('content-type') || '').toLowerCase();
          if (ct && !ct.includes('application/json') && !ct.includes('text/plain')) {
            const err = new Error('Unexpected non-JSON response from Azure DevOps (check authentication).');
            recordError(url, err.message);
            throw err;
          }

          const data = ct.includes('text/plain') && options.allowText
            ? await res.text()
            : await res.json();

          const contToken = res.headers?.get('x-ms-continuationtoken') || res.headers?.get('X-MS-ContinuationToken') || '';
          const headersMeta = { continuationToken: contToken };

          if (allowCache) {
            cache.set(key, {
              data,
              headers: headersMeta,
              expiresAt: Date.now() + config.cacheTtlMs
            });
          }

          telemetry.totalLatencyMs += (Date.now() - started);
          return options.includeHeaders ? { data, headers: headersMeta } : data;
        }
      } catch (err) {
        if (!String(err.message || '').startsWith('HTTP ')) {
          recordError(url, err.message || 'Network failure');
        }
        throw err;
      } finally {
        authMgr.releaseAbortController(controller);
        releaseSlot();
      }
    }

    async function fetchAllPages(baseUrl, options = {}) {
      const items = [];
      let token = '';
      let page = 0;
      const maxPages = options.maxPages || config.maxContinuationPages;

      while (page < maxPages) {
        const sep = baseUrl.includes('?') ? '&' : '?';
        const pagedUrl = token
          ? `${baseUrl}${sep}continuationToken=${encodeURIComponent(token)}`
          : baseUrl;
        const result = await fetchJson(pagedUrl, { ...options, includeHeaders: true });
        const pageValues = Array.isArray(result?.data?.value) ? result.data.value : [];
        items.push(...pageValues);
        token = result?.headers?.continuationToken || '';
        page++;
        if (!token) break;
      }
      return { value: items, count: items.length, pagesFetched: page };
    }

    async function runBounded(tasks, limit = config.maxConcurrency) {
      const results = new Array(tasks.length);
      let cursor = 0;
      const workers = Array.from({ length: Math.min(Math.max(1, limit), Math.max(1, tasks.length)) }, async () => {
        while (cursor < tasks.length) {
          const idx = cursor++;
          results[idx] = await tasks[idx]();
        }
      });
      await Promise.all(workers);
      return results;
    }

    function getTelemetry() {
      const completed = Math.max(1, telemetry.totalRequests - telemetry.retryCount);
      return {
        ...telemetry,
        cacheSize: cache.size,
        inFlight,
        avgLatencyMs: Math.round(telemetry.totalLatencyMs / completed),
        recentErrors: [...telemetry.recentErrors]
      };
    }

    function resetTelemetry() {
      telemetry.totalRequests = 0;
      telemetry.cacheHits = 0;
      telemetry.cacheMisses = 0;
      telemetry.throttled429Count = 0;
      telemetry.retryCount = 0;
      telemetry.errorCount = 0;
      telemetry.totalLatencyMs = 0;
      telemetry.recentErrors = [];
    }

    return {
      configure,
      getConfig: () => ({ ...config }),
      buildCacheKey,
      invalidateCache,
      fetchJson,
      fetchAllPages,
      runBounded,
      getTelemetry,
      resetTelemetry
    };
  }

  // Volatile in-memory session storage for Azure Resource Manager (ARM) & Application Insights credentials.
  function createAzureMonitorAuth() {
    let armToken = '';
    let appInsightsAppId = '';
    let appInsightsApiKey = '';
    let appInsightsBearer = '';

    function setArmToken(token) {
      armToken = String(token || '').trim().replace(/^Bearer\s+/i, '');
      return !!armToken;
    }

    function getArmAuthHeader() {
      return armToken ? ('Bearer ' + armToken) : '';
    }

    function isArmAuthenticated() {
      return !!armToken;
    }

    function setAppInsightsCredentials({ appId = '', apiKey = '', bearerToken = '' } = {}) {
      appInsightsAppId = String(appId || '').trim();
      appInsightsApiKey = String(apiKey || '').trim();
      appInsightsBearer = String(bearerToken || '').trim().replace(/^Bearer\s+/i, '');
      return !!(appInsightsAppId && (appInsightsApiKey || appInsightsBearer));
    }

    function getAppInsightsCredentials() {
      return {
        configured: !!(appInsightsAppId && (appInsightsApiKey || appInsightsBearer)),
        appId: appInsightsAppId,
        hasApiKey: !!appInsightsApiKey,
        hasBearer: !!appInsightsBearer,
        getHeaders: () => {
          if (appInsightsBearer) return { 'Authorization': 'Bearer ' + appInsightsBearer, 'Accept': 'application/json' };
          if (appInsightsApiKey) return { 'x-api-key': appInsightsApiKey, 'Accept': 'application/json' };
          return null;
        }
      };
    }

    function clear() {
      armToken = '';
      appInsightsAppId = '';
      appInsightsApiKey = '';
      appInsightsBearer = '';
    }

    return {
      setArmToken,
      getArmAuthHeader,
      isArmAuthenticated,
      setAppInsightsCredentials,
      getAppInsightsCredentials,
      clear
    };
  }

  const AzureMonitorAuth = createAzureMonitorAuth();
  AuthManager.onSessionClear(() => AzureMonitorAuth.clear());

  const EnterpriseClient = createEnterpriseClient(AuthManager);

  global.AzdoSecurity = {
    AZDO_ENTRA_SCOPE,
    escapeHtml,
    sanitizeUrl,
    sanitizeOrgSlug,
    isValidOrgSlug,
    sanitizeCsvCell,
    redactText,
    redactSensitiveObject,
    AuthManager,
    AzureMonitorAuth,
    EnterpriseClient,
    ServiceHitTracker,
    getAuthHeader: () => AuthManager.getAuthHeader()
  };
  global.AzdoEnterpriseClient = EnterpriseClient;
})(window);
