// Azure DevOps Extension SDK Integration & Host Context Adapter
(function (global) {
  function isEmbeddedContext() {
    try {
      if (global.SDK && typeof global.SDK.init === 'function') return true;
      if (global.VSS && typeof global.VSS.init === 'function') return true;
      const qs = new URLSearchParams(global.location.search || '');
      if (qs.get('embedded') === '1') return true;
      return global.self !== global.top;
    } catch (_) {
      return false;
    }
  }

  function mapHostTheme(themePayload) {
    const raw = String(
      themePayload?.name ||
      themePayload?.themeName ||
      themePayload?.id ||
      (typeof themePayload === 'string' ? themePayload : '')
    ).toLowerCase();
    if (!raw) return null;
    if (raw.includes('dark') || raw.includes('night') || raw.includes('neptune')) return 'dark';
    if (raw.includes('light') || raw.includes('day') || raw.includes('default')) return 'light';
    return null;
  }

  async function initExtensionContext(onThemeChange) {
    const embedded = isEmbeddedContext();
    if (embedded && global.document?.body) {
      global.document.body.classList.add('azdo-embedded-host');
    }

    const result = {
      embedded,
      sdkType: null,
      org: '',
      project: '',
      user: null,
      theme: null
    };

    // 1. Modern azure-devops-extension-sdk (window.SDK)
    if (global.SDK && typeof global.SDK.init === 'function') {
      try {
        await Promise.resolve(global.SDK.init({ loaded: false, applyTheme: true }));
        if (typeof global.SDK.ready === 'function') {
          await global.SDK.ready();
        }
        result.sdkType = 'SDK';

        const host = typeof global.SDK.getHost === 'function' ? global.SDK.getHost() : null;
        const orgSlug = global.AzdoSecurity
          ? global.AzdoSecurity.sanitizeOrgSlug(host?.name || '')
          : (host?.name || '');
        result.org = orgSlug || '';
        result.user = typeof global.SDK.getUser === 'function' ? global.SDK.getUser() : null;

        if (typeof global.SDK.getService === 'function') {
          try {
            const pageSvc = await global.SDK.getService('ms.vss-tfs-web.tfs-page-data-service');
            const projectInfo = pageSvc && typeof pageSvc.getProject === 'function'
              ? await pageSvc.getProject()
              : null;
            if (projectInfo?.name) result.project = String(projectInfo.name);
          } catch (_) { }
        }

        const cfg = typeof global.SDK.getConfiguration === 'function' ? global.SDK.getConfiguration() : null;
        result.theme = mapHostTheme(cfg?.theme || global.SDK.getTheme?.());

        if (typeof global.SDK.notifyLoadSucceeded === 'function') {
          global.SDK.notifyLoadSucceeded();
        }
      } catch (err) {
        if (global.SDK && typeof global.SDK.notifyLoadFailed === 'function') {
          global.SDK.notifyLoadFailed(err);
        }
      }
    } else if (global.VSS && typeof global.VSS.init === 'function') {
      // 2. Legacy vss-web-extension-sdk (window.VSS)
      try {
        await new Promise((resolve) => {
          global.VSS.init({ explicitNotifyLoaded: true, usePlatformStyles: true, usePlatformScripts: true });
          global.VSS.ready(resolve);
        });
        result.sdkType = 'VSS';
        const ctx = typeof global.VSS.getWebContext === 'function' ? global.VSS.getWebContext() : null;
        const rawOrg = ctx?.account?.name || ctx?.collection?.name || '';
        result.org = global.AzdoSecurity ? global.AzdoSecurity.sanitizeOrgSlug(rawOrg) : rawOrg;
        result.project = ctx?.project?.name || '';
        result.user = ctx?.user || null;
        if (typeof global.VSS.notifyLoadSucceeded === 'function') {
          global.VSS.notifyLoadSucceeded();
        }
      } catch (_) { }
    }

    if (typeof onThemeChange === 'function') {
      if (result.theme) onThemeChange(result.theme);
      global.addEventListener('message', (evt) => {
        if (!evt || !evt.data || typeof evt.data !== 'object') return;
        const mapped = mapHostTheme(evt.data.theme || (evt.data.type === 'themeChanged' ? evt.data.themeName : ''));
        if (mapped) onThemeChange(mapped);
      });
    }

    return result;
  }

  global.AzdoExtensionAdapter = {
    isEmbeddedContext,
    mapHostTheme,
    initExtensionContext
  };
})(window);
