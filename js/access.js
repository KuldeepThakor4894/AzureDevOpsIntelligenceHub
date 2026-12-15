// Azure DevOps Intelligence Hub - Project Security Groups & Access Module
window.AccessModule = {
  items: [],
  allItems: [],
  index: 0,
  pageSize: 25,
  currentProject: '',
  currentOrg: '',
  searchTerm: '',
  roleFilter: 'all',

  escapeHtml(str) {
    return window.AzdoSecurity ? window.AzdoSecurity.escapeHtml(str) : String(str ?? '');
  },

  async fetch(org, project, pat, filterQuery) {
    const cleanOrg = window.AzdoSecurity ? window.AzdoSecurity.sanitizeOrgSlug(org) : org;
    this.currentOrg = cleanOrg;
    this.currentProject = project;
    this.searchTerm = (filterQuery || '').trim().toLowerCase();
    const auth = (window.AzdoSecurity && window.AzdoSecurity.getAuthHeader()) || (pat && pat !== '[SESSION]' ? ('Basic ' + btoa(':' + pat)) : '');
    if (!cleanOrg || !auth) throw new Error('Authentication session is missing or expired.');
    const API_VERSION = '7.1-preview.1';

    let accessRows = [];
    let groupMemberCounts = {};
    const roleMap = {
      'Project Administrators': 'Admin',
      'Build Administrators': 'Admin',
      'Release Administrators': 'Admin',
      'Contributors': 'Contributor',
      'Readers': 'Reader',
      'CBB Readers': 'Reader',
      'Project Valid Users': 'Reader'
    };

    window.HubApp.setStatus(`Discovering all project security groups in ${project}...`, 'info');

    // Helper: Direct Fetch with Header Continuation & Auth Checks
    const fetchAzDo = async (url, returnHeaders = false) => {
      const controller = window.AzdoSecurity?.AuthManager?.registerAbortController();
      try {
        const res = await fetch(url, {
          headers: {
            'Authorization': auth,
            'Accept': 'application/json'
          },
          signal: controller ? controller.signal : undefined
        });
        if (res.status === 203 || res.status === 401) throw new Error('HTTP 401/203: Authentication failed or session expired.');
        if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
        const data = await res.json();
        return returnHeaders ? { data, headers: res.headers } : data;
      } finally {
        window.AzdoSecurity?.AuthManager?.releaseAbortController(controller);
      }
    };

    // Step 1: Get Project Metadata & Storage Key Scope Descriptor
    let projectId = '';
    let scopeDescriptor = '';
    try {
      const projMetaUrl = `https://dev.azure.com/${encodeURIComponent(cleanOrg)}/_apis/projects/${encodeURIComponent(project)}?api-version=${API_VERSION}`;
      const projMeta = await fetchAzDo(projMetaUrl);
      projectId = projMeta.id;

      try {
        const descUrl = `https://vssps.dev.azure.com/${encodeURIComponent(cleanOrg)}/_apis/graph/descriptors/${encodeURIComponent(projectId)}?api-version=${API_VERSION}`;
        const descData = await fetchAzDo(descUrl);
        scopeDescriptor = descData.value || '';
      } catch (e) {
        console.warn('Could not query scope descriptor directly, using strict project principal prefix filter.', e);
      }
    } catch (pe) {
      console.warn('Could not query project metadata:', pe);
    }

    // Step 2: Fetch ALL Graph Groups strictly isolated to Project Scope (never leak org-wide/other-project groups)
    let graphGroups = [];
    let continuationToken = '';
    const projectPrefix = `[${String(project || '').toLowerCase()}]\\`;

    do {
      const tokenParam = continuationToken ? `&continuationToken=${encodeURIComponent(continuationToken)}` : '';
      const scopeParam = scopeDescriptor ? `&scopeDescriptor=${encodeURIComponent(scopeDescriptor)}` : '';
      const groupsUrl = `https://vssps.dev.azure.com/${encodeURIComponent(cleanOrg)}/_apis/graph/groups?api-version=${API_VERSION}${scopeParam}${tokenParam}`;

      try {
        const { data: gData, headers } = await fetchAzDo(groupsUrl, true);
        if (gData && gData.value) {
          const validGroups = gData.value.filter(g => {
            const matchesScope = scopeDescriptor && g.scopeDescriptor === scopeDescriptor;
            const matchesProjectPrincipal = (g.principalName || '').toLowerCase().startsWith(projectPrefix);
            return matchesScope || matchesProjectPrincipal;
          });
          graphGroups.push(...validGroups);
        }
        continuationToken = (headers && (headers.get('x-ms-continuationtoken') || headers.get('X-MS-ContinuationToken'))) || gData?.continuationToken || '';
      } catch (ge) {
        console.warn('Graph API call error:', ge);
        break;
      }
    } while (continuationToken);

    // Step 3: Include all Project Teams
    try {
      const teamsUrl = `https://dev.azure.com/${encodeURIComponent(cleanOrg)}/_apis/projects/${encodeURIComponent(project)}/teams?api-version=${API_VERSION}`;
      const tData = await fetchAzDo(teamsUrl);
      (tData.value || []).forEach(team => {
        if (!graphGroups.some(g => (g.displayName || g.name) === team.name)) {
          graphGroups.push({
            displayName: team.name,
            descriptor: team.id,
            principalName: `[${project}]\\${team.name}`,
            description: team.description || 'Project Team backlog and iteration planning group',
            isTeam: true
          });
        }
      });
    } catch (te) {
      console.warn('Teams discovery warning:', te);
    }

    // Step 3b: Query Project Security Namespaces & ACLs for real inherited/explicit permissions
    const projectAclAllowDeny = new Map();
    if (projectId) {
      try {
        const nsData = await fetchAzDo(`https://dev.azure.com/${encodeURIComponent(cleanOrg)}/_apis/securitynamespaces?api-version=${API_VERSION}`);
        const projectNs = (nsData?.value || []).find(ns => (ns.name || '').toLowerCase() === 'project');
        if (projectNs?.namespaceId) {
          const token = `$PROJECT:vstfs:///Classification/TeamProject/${projectId}`;
          const aclUrl = `https://dev.azure.com/${encodeURIComponent(cleanOrg)}/_apis/accesscontrollists/${encodeURIComponent(projectNs.namespaceId)}?token=${encodeURIComponent(token)}&includeExtendedInfo=true&api-version=${API_VERSION}`;
          const aclData = await fetchAzDo(aclUrl);
          const acesDict = aclData?.value?.[0]?.acesDictionary || {};
          const actions = projectNs.actions || [];
          Object.entries(acesDict).forEach(([desc, ace]) => {
            const allowBits = ace.allow || 0;
            const denyBits = ace.deny || 0;
            const inheritedAllow = ace.extendedInfo?.inheritedAllow || 0;
            const effAllow = ace.extendedInfo?.effectiveAllow ?? (allowBits | inheritedAllow);
            const grantedNames = actions
              .filter(act => (effAllow & act.bit) === act.bit)
              .map(act => act.displayName || act.name);
            const deniedNames = actions
              .filter(act => (denyBits & act.bit) === act.bit)
              .map(act => act.displayName || act.name);
            projectAclAllowDeny.set(desc.toLowerCase(), {
              granted: grantedNames,
              denied: deniedNames,
              isInherited: inheritedAllow > 0
            });
          });
        }
      } catch (aclErr) {
        console.warn('ACL/SecurityNamespace lookup notice:', aclErr);
      }
    }

    window.HubApp.setStatus(`Found ${graphGroups.length} security groups/teams. Resolving members & ACLs...`, 'info');

    // Helper: Batch subject lookup to avoid N+1 requests and include Service Principals
    const batchResolveSubjects = async (descriptors) => {
      const unique = Array.from(new Set(descriptors.filter(Boolean)));
      const map = new Map();
      if (!unique.length) return map;
      for (let i = 0; i < unique.length; i += 50) {
        const chunk = unique.slice(i, i + 50);
        try {
          const res = await fetch(`https://vssps.dev.azure.com/${encodeURIComponent(cleanOrg)}/_apis/graph/subjectlookup?api-version=${API_VERSION}`, {
            method: 'POST',
            headers: { 'Authorization': auth, 'Accept': 'application/json', 'Content-Type': 'application/json' },
            body: JSON.stringify({ lookupKeys: chunk.map(d => ({ descriptor: d })) })
          });
          if (res.ok) {
            const data = await res.json();
            Object.entries(data.value || {}).forEach(([k, v]) => map.set(k, v));
          }
        } catch (_) { }
      }
      return map;
    };

    // Step 4: Resolve Members and Attributes for Every Group
    for (const group of graphGroups) {
      const groupName = group.displayName || group.name || 'Security Group';
      const groupDescriptor = group.descriptor || '';
      const groupPrincipal = group.principalName || `[${project}]\\${groupName}`;
      const lowerName = groupName.toLowerCase();

      // Resolve Access Level Role
      const groupRole = roleMap[groupName] || (lowerName.includes('admin') ? 'Admin' : (lowerName.includes('reader') ? 'Reader' : 'Contributor'));

      // Resolve Group Description
      let description = group.description;
      if (!description || typeof description !== 'string' || description.trim() === '' || description.toLowerCase() === 'undefined') {
        if (lowerName.includes('project administrator')) {
          description = 'Full administrative control over project settings, security permissions, and all resources.';
        } else if (lowerName.includes('build administrator')) {
          description = 'Members can administer build pipelines, agent queues, and build definitions.';
        } else if (lowerName.includes('release administrator') || lowerName.includes('release approver')) {
          description = 'Members can manage and approve release definitions and deployment environments.';
        } else if (lowerName.includes('contributor')) {
          description = 'Members can contribute code, create branches, run pipelines, and manage work items.';
        } else if (lowerName.includes('reader')) {
          description = 'Members have read-only access to repositories, builds, work items, and dashboards.';
        } else if (lowerName.includes('valid user')) {
          description = 'All authenticated users with basic access to view project resources.';
        } else if (group.isTeam || lowerName.includes('team')) {
          description = 'Project team members with access to team backlogs, boards, and sprints.';
        } else {
          description = 'Azure DevOps Project Security Group.';
        }
      }

      // Resolve Group Type
      let groupType = 'DevOps Group';
      if (group.isTeam) {
        groupType = 'Project Team';
      } else if (group.origin === 'aad' || (group.principalName && !group.principalName.startsWith('['))) {
        groupType = 'Entra ID Group';
      } else if (lowerName.includes('admin')) {
        groupType = 'Admin Group';
      } else {
        groupType = 'Security Group';
      }

      // Resolve Assigned Permissions from live ACLs when available, else fallback label
      const aclInfo = Array.from(projectAclAllowDeny.entries()).find(([k]) =>
        (groupDescriptor && k.includes(groupDescriptor.toLowerCase())) ||
        (group.originId && k.includes(group.originId.toLowerCase()))
      )?.[1];

      let permissions = 'View & Read Permissions';
      if (aclInfo && (aclInfo.granted.length > 0 || aclInfo.denied.length > 0)) {
        const allowTxt = aclInfo.granted.slice(0, 6).join(', ');
        const inhTxt = aclInfo.isInherited ? ' [Inherited]' : '';
        const denyTxt = aclInfo.denied.length ? ` | Deny: ${aclInfo.denied.slice(0, 3).join(', ')}` : '';
        permissions = `${allowTxt || 'Configured'}${inhTxt}${denyTxt}`;
      } else if (groupRole === 'Admin' || lowerName.includes('project administrator')) {
        permissions = 'Full Control (Administer, Manage Security, Delete)';
      } else if (lowerName.includes('build administrator') || lowerName.includes('build and release')) {
        permissions = 'Administer Builds, Manage Queues, Edit Pipelines';
      } else if (lowerName.includes('release approver') || lowerName.includes('release admin')) {
        permissions = 'Approve Releases, Manage Environments & Deployments';
      } else if (groupRole === 'Contributor' || lowerName.includes('contributor') || group.isTeam) {
        permissions = 'Contribute Code, Create PRs, Queue Builds, Edit Work Items';
      } else if (groupRole === 'Reader' || lowerName.includes('reader') || lowerName.includes('valid user')) {
        permissions = 'Read-Only (View Code, Pipelines, Work Items)';
      } else {
        permissions = 'Standard Member Access (View & Contribute)';
      }

      // Query Group Members via batch subjectlookup
      let members = [];
      try {
        if (group.isTeam) {
          const teamMembersUrl = `https://dev.azure.com/${encodeURIComponent(cleanOrg)}/_apis/projects/${encodeURIComponent(project)}/teams/${encodeURIComponent(group.displayName || group.name)}/members?api-version=${API_VERSION}`;
          const tmData = await fetchAzDo(teamMembersUrl);
          members = (tmData.value || []).map(m => ({
            displayName: m.identity?.displayName || m.displayName || 'Team Member',
            uniqueName: m.identity?.uniqueName || m.uniqueName || '',
            mailAddress: m.identity?.mailAddress || m.mailAddress || '',
            subjectKind: 'user'
          }));
        } else if (groupDescriptor) {
          const memsUrl = `https://vssps.dev.azure.com/${encodeURIComponent(cleanOrg)}/_apis/graph/memberships/${encodeURIComponent(groupDescriptor)}?direction=down&api-version=${API_VERSION}`;
          const mData = await fetchAzDo(memsUrl);
          const memberDescriptors = (mData.value || []).map(m => m.memberDescriptor).filter(Boolean);
          const resolvedMap = await batchResolveSubjects(memberDescriptors);

          members = await Promise.all(memberDescriptors.map(async (mDesc) => {
            const subj = resolvedMap.get(mDesc);
            if (subj) {
              const kind = (subj.subjectKind || '').toLowerCase();
              const prefix = kind === 'group' ? '[Nested Group] ' : (kind === 'serviceprincipal' ? '[Service Principal] ' : '');
              return {
                displayName: prefix + (subj.displayName || subj.principalName || 'Identity'),
                uniqueName: subj.principalName || subj.mailAddress || mDesc,
                mailAddress: subj.mailAddress || '',
                subjectKind: kind || 'user'
              };
            }
            // Individual fallback if subjectlookup unavailable
            try {
              const uData = await fetchAzDo(`https://vssps.dev.azure.com/${encodeURIComponent(cleanOrg)}/_apis/graph/users/${encodeURIComponent(mDesc)}?api-version=${API_VERSION}`);
              return {
                displayName: uData.displayName || 'User',
                uniqueName: uData.principalName || uData.mailAddress || '',
                mailAddress: uData.mailAddress || '',
                subjectKind: 'user'
              };
            } catch (_) {
              try {
                const subGData = await fetchAzDo(`https://vssps.dev.azure.com/${encodeURIComponent(cleanOrg)}/_apis/graph/groups/${encodeURIComponent(mDesc)}?api-version=${API_VERSION}`);
                return {
                  displayName: `[Nested Group] ${subGData.displayName || 'Group'}`,
                  uniqueName: subGData.principalName || '',
                  mailAddress: '',
                  subjectKind: 'group'
                };
              } catch (_) {
                return { displayName: 'Service / External Identity', uniqueName: mDesc, mailAddress: '', subjectKind: 'unknown' };
              }
            }
          }));
        }
      } catch (err) {
        console.warn(`Could not resolve members for group ${groupName}:`, err);
      }

      groupMemberCounts[groupName] = members.length;
      const membersNames = members.map(m => m.displayName || m.uniqueName).filter(Boolean);
      const membersStr = membersNames.join(', ');

      // Create Complete Group Row Object
      accessRows.push({
        ProjectName: project,
        GroupName: groupName,
        GroupDescription: description,
        GroupRole: groupRole,
        GroupDescriptor: groupDescriptor,
        GroupPrincipal: groupPrincipal,
        GroupType: groupType,
        MembersCount: members.length,
        TotalMembers: members.length,
        MembersStr: membersStr,
        Permissions: permissions,
        AssignedPermissions: permissions,
        members: members,
        rawGroup: group
      });
    }

    this.allItems = accessRows;
    this.items = accessRows;
    this.index = 0;

    // Aggregate deduplicated user metrics for 6 dynamic summary cards
    const totalGroupsCount = accessRows.length;
    const allUsersMap = new Map();
    const adminUsersSet = new Set();
    const contribUsersSet = new Set();
    const readerUsersSet = new Set();

    accessRows.forEach(row => {
      row.members.forEach(m => {
        if (m.subjectKind === 'group' || String(m.displayName || '').startsWith('[Nested Group]')) return;
        const key = (m.uniqueName || m.mailAddress || m.displayName || '').toLowerCase();
        if (key) {
          allUsersMap.set(key, m);
          if (row.GroupRole === 'Admin') adminUsersSet.add(key);
          else if (row.GroupRole === 'Contributor') contribUsersSet.add(key);
          else if (row.GroupRole === 'Reader') readerUsersSet.add(key);
        }
      });
    });

    const totalUsersCount = allUsersMap.size;
    const adminsCount = adminUsersSet.size;
    const contribCount = contribUsersSet.size;
    const readersCount = readerUsersSet.size;
    const reviewCount = adminsCount;

    // Update 6 Dynamic Summary Cards in Module Header
    const elAccGroups = document.getElementById('accessValTotalGroups') || document.getElementById('accValTotalGroups');
    if (elAccGroups) elAccGroups.textContent = totalGroupsCount;
    const elChipGroups = document.getElementById('accessChipProjectGroups');
    if (elChipGroups) elChipGroups.textContent = `${totalGroupsCount} Groups`;

    const elAccUsers = document.getElementById('accessValTotalUsers') || document.getElementById('accValTotalUsers');
    if (elAccUsers) elAccUsers.textContent = totalUsersCount;
    const elChipUsers = document.getElementById('accessChipUsersScope');
    if (elChipUsers) elChipUsers.textContent = `${totalUsersCount} Identities`;

    const elAccAdmins = document.getElementById('accessValAdmins') || document.getElementById('accValAdmins');
    if (elAccAdmins) elAccAdmins.textContent = adminsCount;
    const elChipAdmins = document.getElementById('accessChipAdmins');
    if (elChipAdmins) elChipAdmins.textContent = `${adminsCount} Admins`;

    const elAccContrib = document.getElementById('accessValContributors') || document.getElementById('accValContributors');
    if (elAccContrib) elAccContrib.textContent = contribCount;
    const elChipContrib = document.getElementById('accessChipContributors');
    if (elChipContrib) elChipContrib.textContent = `${contribCount} Active`;

    const elAccReaders = document.getElementById('accessValReaders') || document.getElementById('accValReaders');
    if (elAccReaders) elAccReaders.textContent = readersCount;
    const elChipReaders = document.getElementById('accessChipReaders');
    if (elChipReaders) elChipReaders.textContent = `${readersCount} Readers`;

    const elAccReview = document.getElementById('accessValReview') || document.getElementById('accValReview');
    if (elAccReview) elAccReview.textContent = reviewCount;
    const elChipReview = document.getElementById('accessChipReview');
    if (elChipReview) elChipReview.textContent = `${reviewCount} Review`;

    const elAccLastUpd = document.getElementById('accessLastUpdatedText');
    if (elAccLastUpd) elAccLastUpd.textContent = `Last updated: ${new Date().toLocaleTimeString(undefined, { hour12: false })}`;

    window.HubApp.setKpis(
      this.searchTerm ? `Filtered: "${this.searchTerm}"` : `${project} (All Groups)`,
      'Security Groups',
      totalGroupsCount,
      'Active Permissions',
      this.allItems.length,
      'Security Mode',
      'Graph Security'
    );

    this.filterAndRender();

    // Render chart
    const topGroups = [...this.allItems].sort((a, b) => b.MembersCount - a.MembersCount).slice(0, 8);
    const chartLabels = topGroups.length ? topGroups.map(g => g.GroupName) : ['No Groups'];
    const chartValues = topGroups.length ? topGroups.map(g => g.MembersCount) : [0];

    window.HubApp.renderChart(chartLabels, chartValues, 'Members per Security Group');
  },

  getRoleBadge(role) {
    if (role === 'Admin') {
      return `<span class="badge badge-failed"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path></svg>Admin</span>`;
    } else if (role === 'Contributor') {
      return `<span class="badge badge-inprogress"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"></polyline></svg>Contributor</span>`;
    }
    return `<span class="badge badge-active"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"></circle></svg>Reader</span>`;
  },

  filterAndRender() {
    let list = this.allItems;

    if (this.searchTerm) {
      const q = this.searchTerm;
      list = list.filter(row => {
        return (
          (row.GroupName && row.GroupName.toLowerCase().includes(q)) ||
          (row.GroupDescription && row.GroupDescription.toLowerCase().includes(q)) ||
          (row.GroupType && row.GroupType.toLowerCase().includes(q)) ||
          (row.Permissions && row.Permissions.toLowerCase().includes(q)) ||
          (row.MembersStr && row.MembersStr.toLowerCase().includes(q)) ||
          (row.members && row.members.some(m =>
            (m.displayName && m.displayName.toLowerCase().includes(q)) ||
            (m.uniqueName && m.uniqueName.toLowerCase().includes(q)) ||
            (m.mailAddress && m.mailAddress.toLowerCase().includes(q))
          )) ||
          String(row.GroupDescriptor || '').toLowerCase().includes(q)
        );
      });
    }

    if (this.roleFilter && this.roleFilter !== 'all') {
      const rf = this.roleFilter.toLowerCase();
      list = list.filter(row => (row.GroupRole || '').toLowerCase() === rf);
    }

    this.items = list;
    this.index = 0;
    this.render(false);
  },

  filterByRole(role) {
    this.roleFilter = role;
    this.filterAndRender();
  },

  filterBySearch(term) {
    this.searchTerm = (term || '').trim().toLowerCase();
    this.filterAndRender();
  },

  render(append = false) {
    const tbody = document.getElementById('accessTableBody');
    if (!tbody) return;
    if (!append) tbody.innerHTML = '';

    const statsEl = document.getElementById('accessTableStats');
    if (statsEl) {
      statsEl.textContent = `${this.items.length} records`;
    }

    if (this.items.length === 0) {
      tbody.innerHTML = '<tr><td colspan="8" class="p-4 text-center text-slate-400">No security groups or permissions found matching your criteria.</td></tr>';
      document.getElementById('seeMoreAccessContainer')?.classList.add('hidden');
      return;
    }

    const slice = this.items.slice(this.index, this.index + this.pageSize);

    slice.forEach((item, localIdx) => {
      const globalIdx = this.index + localIdx;
      const roleBadge = this.getRoleBadge(item.GroupRole);

      // Determine badge class for Group Type
      let typeBadgeClass = 'badge-purple';
      if (item.GroupType === 'Project Team') typeBadgeClass = 'badge-teal';
      else if (item.GroupType === 'Admin Group') typeBadgeClass = 'badge-failed';
      else if (item.GroupType === 'Security Group') typeBadgeClass = 'badge-blue';

      // Format Members Badge with tooltip (escaped)
      const safeMembersTitle = this.escapeHtml(item.MembersStr || `${item.MembersCount} Members`);
      const membersBadge = item.MembersCount > 0
        ? `<span class="badge badge-blue" title="${safeMembersTitle}">${item.MembersCount} Members</span>`
        : `<span class="badge badge-canceled">0 Members</span>`;

      // Truncate descriptor cleanly
      const rawDesc = item.GroupDescriptor || '—';
      const shortDesc = rawDesc.length > 20 ? rawDesc.substring(0, 18) + '...' : rawDesc;

      const tr = document.createElement('tr');
      tr.title = 'Click to inspect Group Permission Blade & Members';
      tr.innerHTML = `
        <td><strong>${this.escapeHtml(item.GroupName)}</strong></td>
        <td style="font-size:12px; color:var(--text-secondary); max-width:240px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" title="${this.escapeHtml(item.GroupDescription)}">${this.escapeHtml(item.GroupDescription)}</td>
        <td><code style="font-size:11px;" title="${this.escapeHtml(rawDesc)}">${this.escapeHtml(shortDesc)}</code></td>
        <td><span style="font-size:12px;">${this.escapeHtml(item.ProjectName)}</span></td>
        <td><span class="badge ${typeBadgeClass}">${this.escapeHtml(item.GroupType)}</span></td>
        <td>${membersBadge}</td>
        <td style="font-size:12px; max-width:260px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" title="${this.escapeHtml(item.Permissions)}">${this.escapeHtml(item.Permissions)}</td>
        <td>${roleBadge}</td>
      `;

      tr.addEventListener('click', () => this.openAccessBlade(globalIdx));
      tbody.appendChild(tr);
    });

    this.index += slice.length;

    const rem = this.items.length - this.index;
    const moreBtn = document.getElementById('seeMoreAccessContainer');
    if (moreBtn) {
      moreBtn.classList.toggle('hidden', rem <= 0);
      const counter = document.getElementById('accessRemainingCount');
      if (counter) counter.textContent = rem;
    }
  },

  openAccessBlade(itemIdx) {
    const item = this.items[itemIdx];
    if (!item) return;

    window.BladeController.openBlade({
      title: `${item.GroupName}`,
      subtitle: `Security Group Membership & Role Scope Analysis`,
      breadcrumbProject: this.currentProject,
      breadcrumbResource: `Security > ${item.GroupName}`,
      adoUrl: `https://dev.azure.com/${encodeURIComponent(this.currentOrg)}/${encodeURIComponent(this.currentProject)}/_settings/permissions`,
      rawData: item.rawGroup || item,
      iconSvg: `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path>
        </svg>
      `,
      renderers: {
        overview: () => `
          <div class="blade-section">
            <div class="blade-section-title">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 14 14"></polyline></svg>
              Security Group Overview
            </div>
            <div class="blade-kv-grid">
              <div class="blade-kv-item">
                <span class="blade-kv-label">PROJECT SCOPE</span>
                <span class="blade-kv-value">${this.escapeHtml(item.ProjectName)}</span>
              </div>
              <div class="blade-kv-item">
                <span class="blade-kv-label">SECURITY GROUP</span>
                <span class="blade-kv-value"><code>${this.escapeHtml(item.GroupName)}</code></span>
              </div>
              <div class="blade-kv-item">
                <span class="blade-kv-label">ACCESS LEVEL</span>
                <span class="blade-kv-value">${this.getRoleBadge(item.GroupRole)}</span>
              </div>
              <div class="blade-kv-item">
                <span class="blade-kv-label">GROUP TYPE</span>
                <span class="blade-kv-value"><span class="badge badge-purple">${this.escapeHtml(item.GroupType)}</span></span>
              </div>
              <div class="blade-kv-item" style="grid-column: 1 / -1;">
                <span class="blade-kv-label">GROUP DESCRIPTION</span>
                <span class="blade-kv-value">${this.escapeHtml(item.GroupDescription)}</span>
              </div>
              <div class="blade-kv-item" style="grid-column: 1 / -1;">
                <span class="blade-kv-label">ASSIGNED PERMISSIONS</span>
                <span class="blade-kv-value">${this.escapeHtml(item.Permissions)}</span>
              </div>
              <div class="blade-kv-item" style="grid-column: 1 / -1;">
                <span class="blade-kv-label">GROUP DESCRIPTOR</span>
                <span class="blade-kv-value"><code>${this.escapeHtml(item.GroupDescriptor || item.GroupPrincipal || 'Project Scope')}</code></span>
              </div>
            </div>
          </div>
          <div class="blade-section" style="margin-top:16px;">
            <div class="blade-section-title">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle></svg>
              Assigned Member Identities (${item.members ? item.members.length : 0})
            </div>
            ${(!item.members || item.members.length === 0)
              ? '<div style="color:var(--text-muted); font-size:12px; font-style:italic; padding:12px 0;">No direct individual members assigned to this security group.</div>'
              : `
                <table class="portal-table" style="font-size:12px; margin-top:8px;">
                  <thead>
                    <tr>
                      <th>DISPLAY NAME</th>
                      <th>PRINCIPAL / EMAIL</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${item.members.map(m => `
                      <tr>
                        <td><strong>${this.escapeHtml(m.displayName || 'Member')}</strong></td>
                        <td><code>${this.escapeHtml(m.uniqueName || m.mailAddress || '—')}</code></td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              `
            }
          </div>
        `
      }
    });
  }
};
