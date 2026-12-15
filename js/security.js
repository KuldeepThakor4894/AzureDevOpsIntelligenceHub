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

          const res = await fetch(url, fetchOpts);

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
    EnterpriseClient,
    getAuthHeader: () => AuthManager.getAuthHeader()
  };
  global.AzdoEnterpriseClient = EnterpriseClient;
})(window);
