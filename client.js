window.__ModuleLoader__.load({
  id: 'dsh-plugin-rescue',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useRef, useState } = React

    const NS = 'pluginRescue'
    const API = '/plugin-rescue/api'

    const zh = {
      tab: '插件救援',
      title: '插件救援',
      subtitle: 'DSH 更新后，检查已安装插件是否兼容、是否有适用的新版或同功能替代。',
      refresh: '重新检查',
      checking: '正在检查…',
      meta: '当前 DSH {version} · 上次检查 {time}',
      metaUnknown: '当前 DSH 版本未知',
      neverChecked: '尚未完成检查',
      preparing: '正在准备检查…',
      scanInstalled: '正在读取已安装插件…',
      scanUpdates: '正在检查 {done}/{total} 个插件的版本与兼容性…',
      scanAlternatives: '正在校验同功能替代 {done}/{total}…',
      scanDone: '检查完成',
      scanActive: '正在重新检查，旧结果暂时保留。',
      scanFailed: '检查失败：{message}',
      loadFailed: '无法读取插件救援状态：{message}',
      retry: '重试',
      statsInstalled: '已安装',
      statsIncompatible: '不兼容 / 异常',
      statsUpdates: '可用更新',
      statsReplacements: '已找到替代',
      statsErrorsNote: '其中 {n} 个加载异常',
      notice: '兼容性按当前 DSH {version} 与插件声明判断；“同功能替代”按公开说明匹配并校验实际版本，不代表功能完全等价。下载不会安装、启用或替换现有插件。',
      catalogStale: '社区目录来自过期缓存：{error}',
      catalogUnavailable: '社区目录暂不可用，仍可检查并下载同名兼容更新。{detail}',
      filterAttention: '需处理 {n}',
      filterAll: '全部 {n}',
      filterEmpty: '当前没有需要处理的插件。',
      listEmpty: '没有找到已安装的插件。',
      statusRepair: '可下载修复更新',
      statusReplace: '需要替代',
      statusUpdate: '可更新',
      statusDisabled: '已停用',
      statusOk: '已兼容',
      enabled: '已启用',
      disabled: '已停用',
      requirements: '版本要求：{requirements}',
      directRepair: '发现兼容新版 v{version}，下载后可替换当前不兼容版本。',
      directUpdate: '发现兼容新版 v{version}。',
      directDisabledUpdate: '此插件当前已停用；仍可下载兼容新版 v{version}，需要时可再启用。',
      directCurrent: '未发现更新的发布版本。',
      directLocal: '本地插件，不参与注册表版本更新检查。',
      directGit: 'Git 安装，不参与注册表版本更新检查。',
      directError: '无法检查新版：{reason}',
      directBlockedIncompatible: '发现了新版 v{version}，但它不兼容当前 DSH。',
      directBlockedNotBundle: '发现了新版 v{version}，但它没有声明为 DSH 插件。',
      directBlockedDeprecated: '发现了新版 v{version}，但该版本已弃用。',
      directBlockedOther: '发现了新版 v{version}，但没有适用于当前 DSH 的版本。',
      downloadUpdate: '下载更新',
      downloadCandidate: '下载此版本',
      downloading: '正在下载…',
      downloadOk: '已下载 {name}@{version}，{algorithm} 校验通过。',
      downloadPath: '保存目录：{path}',
      downloadedBadge: '已下载',
      redownload: '重新下载',
      savedInline: '已保存到：{path}',
      downloadFailed: '下载失败：{message}',
      alternativesTitle: '同功能替代（已校验发布包与 DSH 版本门槛）',
      alternativesNote: '按公开功能说明排序；下载前会确认实际 manifest 和兼容性。',
      alternativesFind: '查找同功能替代',
      alternativesRefind: '重新查找同功能替代',
      alternativesSearching: '正在匹配并校验替代插件…',
      alternativesEmpty: '暂未找到经过兼容性校验的同功能替代。',
      alternativesError: '替代查找失败：{message}',
      alternativesBasis: '匹配依据：{reasons}',
      alternativesNameMatch: '名称相关',
      alternativesPercent: '匹配度 {percent}%',
      alternativesFallback: '最新标签 v{latest} 不适用，已自动选择兼容的 v{version}。',
      alternativesDeclared: '已声明兼容当前 DSH',
      alternativesUndeclared: '未声明版本要求，DSH 会尝试加载',
      confidenceHigh: '高度相近',
      confidenceMedium: '功能相关',
      confidenceLow: '可能相关',
      viewSource: '查看来源',
      downloadsTitle: '已下载 {n}',
      downloadsFolder: '下载目录',
      downloadsEmpty: '还没有下载。下载的安装包和解压后的插件目录会保存在这里。',
      downloadsUpdate: '更新 {from} → {version}',
      downloadsReplacement: '用于替代 {name} 的 v{version}',
      downloadsReplacementGeneric: '替代插件 v{version}',
      downloadsVerified: '{algorithm} 已校验',
      downloadsPackageDir: '可安装目录',
      downloadsTarball: '原始安装包',
      downloadsMissing: '文件已被移动或删除',
      downloadsHint: '安装时可在「插件」页的添加菜单选择上面的可安装目录。',
      copy: '复制路径',
      copied: '已复制',
      copyFailed: '复制失败，请手动选择路径。',
      diagnostics: '诊断信息',
      checkNow: '立即检查',
      readyToRetry: '检查尚未完成。确认网络与注册表可用后，可以重新检查。',
      runtimeUnknownError: '无法确定当前 DSH 版本，因此还不能判断兼容性。请确认 DSH 安装完整后重试。',
      footer: '数据来自当前 DSH、公开社区目录与 npm 注册表。替代匹配只是建议，下载后请检查并自行选择是否安装。',
    }

    const en = {
      tab: 'Plugin rescue',
      title: 'Plugin rescue',
      subtitle: 'After a DSH update, check installed plugins for compatibility, newer compatible releases and functionally similar alternatives.',
      refresh: 'Check again',
      checking: 'Checking…',
      meta: 'DSH {version} · last checked {time}',
      metaUnknown: 'Current DSH version is unknown',
      neverChecked: 'Not checked yet',
      preparing: 'Preparing the check…',
      scanInstalled: 'Reading installed plugins…',
      scanUpdates: 'Checking versions and compatibility for {done}/{total} plugins…',
      scanAlternatives: 'Verifying similar alternatives for {done}/{total}…',
      scanDone: 'Check complete',
      scanActive: 'Checking again; the previous results stay visible meanwhile.',
      scanFailed: 'Check failed: {message}',
      loadFailed: 'Could not read Plugin rescue state: {message}',
      retry: 'Retry',
      statsInstalled: 'Installed',
      statsIncompatible: 'Incompatible / errors',
      statsUpdates: 'Updates available',
      statsReplacements: 'Alternatives found',
      statsErrorsNote: 'Includes {n} load errors',
      notice: 'Compatibility follows the current DSH {version} and each manifest’s declarations. “Similar alternatives” are matched from public descriptions and their actual versions are verified, but they are not guaranteed to be equivalent. Downloading never installs, enables or replaces your plugins.',
      catalogStale: 'The community catalog is from stale cache: {error}',
      catalogUnavailable: 'The community catalog is unavailable. Same-name compatible updates can still be checked and downloaded. {detail}',
      filterAttention: 'Needs attention {n}',
      filterAll: 'All {n}',
      filterEmpty: 'Nothing needs attention right now.',
      listEmpty: 'No installed plugins were found.',
      statusRepair: 'Compatible fix available',
      statusReplace: 'Replacement needed',
      statusUpdate: 'Update available',
      statusDisabled: 'Disabled',
      statusOk: 'Compatible',
      enabled: 'Enabled',
      disabled: 'Disabled',
      requirements: 'Requires: {requirements}',
      directRepair: 'Compatible v{version} is available to replace the version that does not run.',
      directUpdate: 'Compatible v{version} is available.',
      directDisabledUpdate: 'This plugin is currently disabled; compatible v{version} can still be downloaded and enabled later.',
      directCurrent: 'No newer published release was found.',
      directLocal: 'Local plugin; registry update checks do not apply.',
      directGit: 'Git-installed plugin; registry update checks do not apply.',
      directError: 'Could not check for updates: {reason}',
      directBlockedIncompatible: 'v{version} was published, but it is not compatible with this DSH.',
      directBlockedNotBundle: 'v{version} was published, but it does not declare a DSH bundle.',
      directBlockedDeprecated: 'v{version} was published, but that release is deprecated.',
      directBlockedOther: 'v{version} was published, but no release fits this DSH.',
      downloadUpdate: 'Download update',
      downloadCandidate: 'Download this version',
      downloading: 'Downloading…',
      downloadOk: 'Downloaded {name}@{version}; {algorithm} verified.',
      downloadPath: 'Saved to: {path}',
      downloadedBadge: 'Downloaded',
      redownload: 'Download again',
      savedInline: 'Saved to: {path}',
      downloadFailed: 'Download failed: {message}',
      alternativesTitle: 'Similar alternatives (release and DSH version gate checked)',
      alternativesNote: 'Ranked from public descriptions; the actual manifest and compatibility are checked before a version is offered.',
      alternativesFind: 'Find similar alternatives',
      alternativesRefind: 'Find alternatives again',
      alternativesSearching: 'Matching and verifying alternative plugins…',
      alternativesEmpty: 'No alternative that passed the compatibility check was found yet.',
      alternativesError: 'Alternative search failed: {message}',
      alternativesBasis: 'Why it matches: {reasons}',
      alternativesNameMatch: 'Related name',
      alternativesPercent: 'Match {percent}%',
      alternativesFallback: 'The latest tag v{latest} does not fit; v{version}, a compatible release, was selected instead.',
      alternativesDeclared: 'Declares compatibility with this DSH',
      alternativesUndeclared: 'No version declaration; DSH will attempt to load it',
      confidenceHigh: 'Closely related',
      confidenceMedium: 'Related function',
      confidenceLow: 'Possibly related',
      viewSource: 'View source',
      downloadsTitle: 'Downloads {n}',
      downloadsFolder: 'Download folder',
      downloadsEmpty: 'No downloads yet. Tarballs and extracted installable folders will be kept here.',
      downloadsUpdate: 'Update {from} → {version}',
      downloadsReplacement: 'v{version} as an alternative to {name}',
      downloadsReplacementGeneric: 'Alternative plugin v{version}',
      downloadsVerified: '{algorithm} verified',
      downloadsPackageDir: 'Installable folder',
      downloadsTarball: 'Original tarball',
      downloadsMissing: 'Files were moved or removed',
      downloadsHint: 'To install, choose the installable folder above from the Add plugin menu on the Plugins page.',
      copy: 'Copy path',
      copied: 'Copied',
      copyFailed: 'Copy failed; select the path manually.',
      diagnostics: 'Diagnostic',
      checkNow: 'Check now',
      readyToRetry: 'The check has not completed. Once the network and registry are reachable, you can try again.',
      runtimeUnknownError: 'The current DSH version could not be determined, so compatibility cannot be judged yet. Verify this DSH installation and try again.',
      footer: 'Data comes from this DSH install, the public community catalog and the npm registry. Alternative matches are suggestions; inspect them and decide yourself whether to install.',
    }

    const CONCEPT_EN = {
      pet: 'Desktop pet / companion',
      wallpaper: 'Wallpaper / dynamic background',
      'wallpaper-engine': 'Wallpaper Engine integration',
      'plugin-market': 'Plugin market / store',
      'dsh-plugin-market': 'DSH community plugin marketplace',
      'vscode-theme': 'VS Code theme migration',
      mcp: 'MCP / Model Context Protocol',
      'mcp-management': 'MCP connector / management',
      balance: 'Balance / quota',
      usage: 'Usage / cost tracking',
      'floating-widget': 'Floating widget / overlay',
      monitor: 'Status / resource monitoring',
      'hardware-monitor': 'CPU / GPU resource monitoring',
      mobile: 'Phone / mobile access',
      remote: 'Remote access / cross-device',
      'skin-theme': 'Skins / themes',
      'computer-use': 'Computer use / desktop automation',
      vision: 'Image understanding / vision',
      scholar: 'Papers / literature research',
      memory: 'Memory / knowledge base',
      documents: 'Documents / notes / reading',
      voice: 'Voice / read aloud',
      translation: 'Translation / bilingual',
      connectors: 'Third-party platform connectors',
      notifications: 'Notifications / reminders',
      terminal: 'Terminal / command line',
      git: 'Git / worktrees',
      workflow: 'Workflow / automation',
      'agent-team': 'Subagents / agent teams',
      search: 'Search / retrieval',
      browser: 'Browser / web automation',
      preview: 'Preview / rendering',
      files: 'File management / browsing',
      calendar: 'Calendar / meetings',
      games: 'Games / interactive entertainment',
      health: 'Health / habits',
      security: 'Permissions / security',
      'developer-tools': 'Developer / debugging tools',
      'model-providers': 'Model access / providers',
      sessions: 'Sessions / chat management',
      'ui-customization': 'UI styling / customization',
      wsl: 'WSL / Windows subsystem',
      identity: 'Persona / character',
      'status-tasks': 'Tasks / status tracking',
    }

    const CSS = [
      '.pr-root{display:flex;flex-direction:column;gap:20px;width:100%;min-width:0;color:var(--dsw-alias-label-primary);font-size:14px;line-height:1.5}',
      '.pr-header{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;flex-wrap:wrap}',
      '.pr-heading{display:flex;flex-direction:column;gap:4px;min-width:0;flex:1 1 260px}',
      '.pr-title{margin:0;font-size:20px;line-height:28px;font-weight:600;letter-spacing:-.01em}',
      '.pr-subtitle,.pr-meta{margin:0;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:20px;overflow-wrap:anywhere}',
      '.pr-meta{font-size:12px;line-height:18px}',
      '.pr-header-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
      '.pr-button{appearance:none;box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:32px;padding:5px 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;line-height:20px;font-weight:500;cursor:pointer;text-decoration:none;white-space:nowrap}',
      '.pr-button:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2)}',
      '.pr-button:disabled{opacity:.5;cursor:default}',
      '.pr-button:focus-visible,.pr-filter:focus-visible,.pr-link:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}',
      '.pr-primary{color:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-layer-1);background:color-mix(in srgb,var(--dsw-alias-brand-primary) 11%,var(--dsw-alias-bg-layer-1))}',
      '.pr-primary:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2);background:color-mix(in srgb,var(--dsw-alias-brand-primary) 18%,var(--dsw-alias-bg-layer-1))}',
      '.pr-link{appearance:none;border:0;padding:0;background:transparent;color:var(--dsw-alias-brand-primary);font:inherit;font-size:12px;line-height:18px;cursor:pointer;text-decoration:none}',
      '.pr-link:hover{text-decoration:underline}',
      '.pr-link:disabled{opacity:.55;cursor:default;text-decoration:none}',
      '.pr-summary{display:grid;grid-template-columns:repeat(auto-fit,minmax(132px,1fr));gap:8px}',
      '.pr-stat{display:flex;flex-direction:column;gap:2px;min-width:0;padding:12px 14px;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1)}',
      '.pr-stat-value{font-size:24px;line-height:30px;font-weight:600;font-variant-numeric:tabular-nums}',
      '.pr-stat-label{color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px}',
      '.pr-stat[data-tone="bad"] .pr-stat-value{color:var(--dsw-alias-state-error-primary)}',
      '.pr-stat[data-tone="brand"] .pr-stat-value{color:var(--dsw-alias-brand-primary)}',
      '.pr-stat[data-tone="good"] .pr-stat-value{color:var(--dsw-alias-state-success-primary)}',
      '.pr-aside{display:flex;flex-direction:column;gap:8px}',
      '.pr-banner{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:10px 12px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1);font-size:13px;line-height:20px;overflow-wrap:anywhere}',
      '.pr-banner[data-tone="error"]{border-color:var(--dsw-alias-state-error-primary);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 9%,var(--dsw-alias-bg-layer-1))}',
      '.pr-banner[data-tone="warn"]{border-color:var(--dsw-alias-state-warn-primary);background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 9%,var(--dsw-alias-bg-layer-1))}',
      '.pr-banner[data-tone="success"]{border-color:var(--dsw-alias-state-success-primary);background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 9%,var(--dsw-alias-bg-layer-1))}',
      '.pr-banner-main{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1 1 260px}',
      '.pr-banner-title{font-weight:500;overflow-wrap:anywhere}',
      '.pr-banner-sub{margin:0;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;overflow-wrap:anywhere}',
      '.pr-notice{margin:0;padding:10px 12px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;overflow-wrap:anywhere}',
      '.pr-toolbar{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;min-width:0}',
      '.pr-tabs{display:inline-flex;gap:2px;padding:3px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1)}',
      '.pr-filter{appearance:none;border:0;border-radius:7px;background:transparent;color:var(--dsw-alias-label-secondary);padding:4px 10px;font:inherit;font-size:13px;line-height:20px;cursor:pointer}',
      '.pr-filter[aria-pressed="true"]{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font-weight:500}',
      '.pr-toolbar-note{color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;overflow-wrap:anywhere}',
      '.pr-list{display:flex;flex-direction:column;gap:10px;margin:0;padding:0;list-style:none;min-width:0}',
      '.pr-item{display:flex;flex-direction:column;gap:12px;min-width:0;padding:16px;border:1px solid var(--dsw-alias-border-l1);border-radius:14px;background:var(--dsw-alias-bg-layer-1)}',
      '.pr-item[data-status="repair"],.pr-item[data-status="replace"]{border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 38%,var(--dsw-alias-border-l1))}',
      '.pr-item[data-status="update"]{border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 30%,var(--dsw-alias-border-l1))}',
      '.pr-row{display:flex;align-items:flex-start;gap:12px;min-width:0}',
      '.pr-avatar{display:flex;align-items:center;justify-content:center;flex:none;width:36px;height:36px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-size:14px;line-height:20px;font-weight:600}',
      '.pr-main{display:flex;flex-direction:column;gap:4px;flex:1;min-width:0}',
      '.pr-title-row{display:flex;align-items:center;flex-wrap:wrap;gap:6px 8px;min-width:0}',
      '.pr-name{margin:0;font-size:15px;line-height:22px;font-weight:600;overflow-wrap:anywhere}',
      '.pr-badge{display:inline-flex;align-items:center;box-sizing:border-box;max-width:100%;min-height:20px;padding:1px 8px;border:1px solid var(--dsw-alias-border-l2);border-radius:999px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-size:11px;line-height:16px;font-weight:500;white-space:nowrap}',
      '.pr-badge[data-tone="error"]{color:var(--dsw-alias-state-error-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 45%,var(--dsw-alias-border-l1));background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 10%,var(--dsw-alias-bg-layer-1))}',
      '.pr-badge[data-tone="brand"]{color:var(--dsw-alias-brand-primary);border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 45%,var(--dsw-alias-border-l1));background:color-mix(in srgb,var(--dsw-alias-brand-primary) 10%,var(--dsw-alias-bg-layer-1))}',
      '.pr-badge[data-tone="success"]{color:var(--dsw-alias-state-success-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 45%,var(--dsw-alias-border-l1));background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 10%,var(--dsw-alias-bg-layer-1))}',
      '.pr-badge[data-tone="warn"]{color:var(--dsw-alias-state-warn-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 45%,var(--dsw-alias-border-l1));background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 10%,var(--dsw-alias-bg-layer-1))}',
      '.pr-meta-row{display:flex;flex-wrap:wrap;align-items:center;gap:2px 10px;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;min-width:0}',
      '.pr-mono{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;overflow-wrap:anywhere}',
      '.pr-desc{margin:2px 0 0;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:20px;overflow-wrap:anywhere;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}',
      '.pr-req{margin:2px 0 0;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;overflow-wrap:anywhere}',
      '.pr-req code{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11px;line-height:17px;padding:1px 5px;border-radius:4px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);word-break:break-word}',
      '.pr-diag{margin:4px 0 0;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;overflow-wrap:anywhere}',
      '.pr-direct{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px 12px;padding-top:10px;border-top:1px solid var(--dsw-alias-border-l1);min-width:0}',
      '.pr-direct-text{margin:0;font-size:13px;line-height:20px;color:var(--dsw-alias-label-primary);overflow-wrap:anywhere;flex:1 1 220px}',
      '.pr-direct-text[data-tone="error"]{color:var(--dsw-alias-state-error-primary)}',
      '.pr-direct-text[data-tone="warn"]{color:var(--dsw-alias-state-warn-primary)}',
      '.pr-direct-text[data-tone="muted"]{color:var(--dsw-alias-label-secondary)}',
      '.pr-actions{display:flex;align-items:center;flex-wrap:wrap;gap:8px}',
      '.pr-saved{display:flex;flex-direction:column;gap:3px;width:100%;min-width:0;padding:8px 10px;border:1px solid color-mix(in srgb,var(--dsw-alias-state-success-primary) 35%,var(--dsw-alias-border-l1));border-radius:8px;background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 7%,var(--dsw-alias-bg-layer-1))}',
      '.pr-saved-row{display:flex;align-items:flex-start;justify-content:space-between;flex-wrap:wrap;gap:4px 8px;min-width:0}',
      '.pr-saved-label{color:var(--dsw-alias-label-secondary);font-size:11px;line-height:17px;font-weight:500}',
      '.pr-saved-path{display:block;min-width:0;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11px;line-height:17px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere;word-break:break-word}',
      '.pr-saved-copy{flex:none}',
      '.pr-alt{display:flex;flex-direction:column;gap:8px;padding-top:12px;border-top:1px dashed var(--dsw-alias-border-l2);min-width:0}',
      '.pr-alt-head{display:flex;align-items:baseline;justify-content:space-between;flex-wrap:wrap;gap:2px 10px}',
      '.pr-alt-title{margin:0;font-size:13px;line-height:20px;font-weight:600}',
      '.pr-alt-note{margin:0;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;overflow-wrap:anywhere}',
      '.pr-candidates{display:flex;flex-direction:column;gap:8px;margin:0;padding:0;list-style:none;min-width:0}',
      '.pr-candidate{display:flex;align-items:flex-start;justify-content:space-between;flex-wrap:wrap;gap:10px;padding:11px 12px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-2);min-width:0}',
      '.pr-candidate-main{display:flex;flex-direction:column;gap:3px;flex:1 1 260px;min-width:0}',
      '.pr-candidate-title{display:flex;align-items:center;flex-wrap:wrap;gap:6px;margin:0;font-size:13px;line-height:20px;font-weight:600;overflow-wrap:anywhere}',
      '.pr-candidate-id{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11px;line-height:17px;font-weight:400;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}',
      '.pr-candidate-desc{margin:0;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;overflow-wrap:anywhere;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden}',
      '.pr-reasons{display:flex;align-items:center;flex-wrap:wrap;gap:4px 6px;margin-top:2px;color:var(--dsw-alias-label-secondary);font-size:11px;line-height:17px}',
      '.pr-chip{display:inline-flex;align-items:center;padding:1px 6px;border:1px solid var(--dsw-alias-border-l1);border-radius:999px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);font-size:11px;line-height:16px}',
      '.pr-candidate-action{display:flex;flex-direction:column;align-items:flex-end;gap:5px;flex:none}',
      '.pr-candidate-links{display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end}',
      '.pr-progress{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;min-height:180px;padding:28px 18px;border:1px solid var(--dsw-alias-border-l1);border-radius:14px;background:var(--dsw-alias-bg-layer-1);text-align:center}',
      '.pr-spinner{width:22px;height:22px;box-sizing:border-box;border:2px solid var(--dsw-alias-border-l2);border-top-color:var(--dsw-alias-brand-primary);border-radius:50%;animation:pr-spin .85s linear infinite}',
      '.pr-progress-text{margin:0;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:20px;overflow-wrap:anywhere}',
      '.pr-progress-bar{width:min(320px,100%);height:4px;border-radius:999px;background:var(--dsw-alias-bg-layer-2);overflow:hidden}',
      '.pr-progress-fill{height:100%;border-radius:inherit;background:var(--dsw-alias-brand-primary);transition:width .25s ease}',
      '.pr-empty{padding:26px 16px;border:1px dashed var(--dsw-alias-border-l2);border-radius:12px;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:20px;text-align:center;overflow-wrap:anywhere}',
      '.pr-downloads{display:flex;flex-direction:column;gap:10px;padding:16px;border:1px solid var(--dsw-alias-border-l1);border-radius:14px;background:var(--dsw-alias-bg-layer-1);min-width:0}',
      '.pr-downloads-head{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px 12px}',
      '.pr-section-title{margin:0;font-size:14px;line-height:22px;font-weight:600}',
      '.pr-folder-row{display:flex;align-items:center;flex-wrap:wrap;gap:6px 8px;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;min-width:0}',
      '.pr-folder-path{overflow-wrap:anywhere}',
      '.pr-download-list{display:flex;flex-direction:column;margin:0;padding:0;list-style:none}',
      '.pr-download{display:flex;align-items:flex-start;justify-content:space-between;flex-wrap:wrap;gap:8px 12px;padding:12px 0;border-top:1px solid var(--dsw-alias-border-l1);min-width:0}',
      '.pr-download:first-child{border-top:0;padding-top:2px}',
      '.pr-download:last-child{padding-bottom:0}',
      '.pr-download-main{display:flex;flex-direction:column;gap:4px;flex:1 1 280px;min-width:0}',
      '.pr-download-title{display:flex;align-items:center;flex-wrap:wrap;gap:6px 8px;font-size:13px;line-height:20px;font-weight:600;overflow-wrap:anywhere}',
      '.pr-download-actions{display:flex;align-items:center;flex-wrap:wrap;gap:8px}',
      '.pr-label{font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary);margin-top:2px}',
      '.pr-path{display:block;margin:0;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11px;line-height:17px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere;word-break:break-word}',
      '.pr-missing{color:var(--dsw-alias-state-warn-primary);font-size:12px;line-height:18px;margin:0}',
      '.pr-footer{margin:0;color:var(--dsw-alias-label-secondary);font-size:11px;line-height:17px;overflow-wrap:anywhere}',
      '.pr-sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}',
      '@keyframes pr-spin{to{transform:rotate(360deg)}}',
      '@media (max-width:640px){.pr-header{flex-direction:column;align-items:stretch}.pr-header-actions{justify-content:flex-start}.pr-summary{grid-template-columns:repeat(2,minmax(0,1fr))}.pr-candidate-action{align-items:flex-start;flex-basis:100%}.pr-candidate-links{justify-content:flex-start}.pr-item{padding:14px}.pr-row{gap:10px}}',
      '@media (prefers-reduced-motion:reduce){.pr-spinner{animation:none}.pr-progress-fill{transition:none}}',
    ].join('')

    function fill(template, values) {
      return String(template ?? '').replace(/\{(\w+)\}/g, (_, key) => values && values[key] !== undefined ? String(values[key]) : '')
    }

    function formatTime(value, language) {
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return '—'
      try {
        return new Intl.DateTimeFormat(language || undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(date)
      } catch {
        return date.toLocaleString()
      }
    }

    async function readResponse(response) {
      let body = null
      try {
        body = await response.json()
      } catch {
        body = null
      }
      if (!response.ok || !body || body.ok === false) {
        const message = body && body.error && body.error.message ? body.error.message : `HTTP ${response.status}`
        throw new Error(message)
      }
      return body
    }

    const STATUS = {
      repair: { key: 'statusRepair', tone: 'error' },
      replace: { key: 'statusReplace', tone: 'error' },
      update: { key: 'statusUpdate', tone: 'brand' },
      disabled: { key: 'statusDisabled', tone: 'neutral' },
      ok: { key: 'statusOk', tone: 'success' },
    }

    const BLOCKED = {
      incompatible: 'directBlockedIncompatible',
      'not-bundle': 'directBlockedNotBundle',
      deprecated: 'directBlockedDeprecated',
      ineligible: 'directBlockedOther',
      unavailable: 'directBlockedOther',
    }

    function toneForCompatibility(candidate) {
      return candidate && candidate.compatibility && candidate.compatibility.kind === 'declared' ? 'success' : 'warn'
    }

    function conceptLabel(concept, isChinese) {
      return isChinese ? concept.label : (CONCEPT_EN[concept.id] || concept.label)
    }

    function RescuePanel(props) {
      const t = props.t
      const getLocale = props.getLocale
      const language = typeof getLocale === 'function' ? String(getLocale() || 'zh') : 'zh'
      const isChinese = language.toLowerCase().startsWith('zh')
      const [state, setState] = useState(null)
      const [loadError, setLoadError] = useState('')
      const [actionError, setActionError] = useState('')
      const [notice, setNotice] = useState(null)
      const [filter, setFilter] = useState('attention')
      const [busy, setBusy] = useState('')
      const [altBusy, setAltBusy] = useState('')
      const [copied, setCopied] = useState('')
      const busyRef = useRef(false)
      const altBusyRef = useRef(false)
      const autoTried = useRef(false)
      const mounted = useRef(true)

      const refresh = useCallback(async () => {
        try {
          const response = await fetch(`${API}/state`, { cache: 'no-store' })
          const body = await readResponse(response)
          if (!mounted.current) return
          setState(body)
          setLoadError('')
        } catch (error) {
          if (!mounted.current) return
          setLoadError(error instanceof Error ? error.message : String(error))
        }
      }, [])

      const startScan = useCallback(async (force) => {
        setActionError('')
        setNotice(null)
        try {
          const response = await fetch(`${API}/scan`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ force: force === true }),
          })
          await readResponse(response)
          await refresh()
        } catch (error) {
          if (!mounted.current) return
          setActionError(error instanceof Error ? error.message : String(error))
        }
      }, [refresh])

      useEffect(() => {
        mounted.current = true
        refresh()
        return () => { mounted.current = false }
      }, [refresh])

      const scanning = Boolean(state && state.scanning)

      useEffect(() => {
        if (!scanning) return undefined
        const timer = window.setInterval(() => { refresh() }, 900)
        return () => { window.clearInterval(timer) }
      }, [scanning, refresh])

      useEffect(() => {
        if (!state || state.scanning || autoTried.current) return
        const reportMatches = Boolean(state.report && state.runtimeVersion && state.report.runtimeVersion === state.runtimeVersion)
        if (!reportMatches && state.runtimeVersion) {
          autoTried.current = true
          startScan(false)
        }
      }, [state, startScan])

      async function copyText(text, key) {
        try {
          await navigator.clipboard.writeText(text)
          setCopied(key)
        } catch {
          setNotice({ tone: 'error', text: t('copyFailed') })
        }
      }

      async function downloadTarget(packageName, version, requestedFor, key) {
        if (busyRef.current) return
        busyRef.current = true
        setBusy(key)
        setNotice(null)
        setActionError('')
        try {
          const response = await fetch(`${API}/download`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ packageName, version, requestedFor }),
          })
          const body = await readResponse(response)
          const record = body.download
          if (!mounted.current) return
          setNotice({
            tone: 'success',
            text: fill(t('downloadOk'), { name: packageName, version, algorithm: String(record.integrity?.algorithm || '').toUpperCase() }),
            detail: fill(t('downloadPath'), { path: record.packageDir || record.tarballPath }),
            path: record.packageDir || record.tarballPath,
            copyKey: `download-${record.tarballPath}`,
          })
          await refresh()
        } catch (error) {
          if (!mounted.current) return
          setNotice({ tone: 'error', text: fill(t('downloadFailed'), { message: error instanceof Error ? error.message : String(error) }) })
        } finally {
          busyRef.current = false
          if (mounted.current) setBusy('')
        }
      }

      async function findAlternatives(packageName) {
        if (altBusyRef.current) return
        altBusyRef.current = true
        setAltBusy(packageName)
        setActionError('')
        setNotice(null)
        try {
          const response = await fetch(`${API}/alternatives`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ packageName, limit: 3 }),
          })
          await readResponse(response)
          if (!mounted.current) return
          // The Host persists the refreshed alternatives on the report item and
          // updates its summary. Always re-read that report as the single truth,
          // so switching tabs or a later scan cannot leave stale local overrides.
          await refresh()
        } catch (error) {
          if (!mounted.current) return
          setActionError(fill(t('alternativesError'), { message: error instanceof Error ? error.message : String(error) }))
        } finally {
          altBusyRef.current = false
          if (mounted.current) setAltBusy('')
        }
      }

      const reportMatches = Boolean(state && state.report && state.runtimeVersion && state.report.runtimeVersion === state.runtimeVersion)
      const report = reportMatches ? state.report : null
      const progress = state && state.progress ? state.progress : null

      function renderProgress(activeReport) {
        let text = t('preparing')
        let fraction = 0
        if (progress) {
          if (progress.phase === 'installed') text = t('scanInstalled')
          else if (progress.phase === 'updates') {
            text = fill(t('scanUpdates'), { done: progress.done, total: progress.total })
            fraction = progress.total > 0 ? progress.done / progress.total : 0
          } else if (progress.phase === 'alternatives') {
            text = fill(t('scanAlternatives'), { done: progress.done, total: progress.total })
            fraction = progress.total > 0 ? progress.done / progress.total : 1
          } else if (progress.phase === 'done') {
            text = t('scanDone')
            fraction = 1
          }
        }
        if (activeReport) {
          return h('div', { className: 'pr-banner', 'data-tone': 'brand', role: 'status' },
            h('div', { className: 'pr-banner-main' },
              h('span', { className: 'pr-banner-title' }, t('scanActive')),
              h('p', { className: 'pr-banner-sub' }, text)),
            h('div', { className: 'pr-spinner', 'aria-hidden': 'true' }))
        }
        return h('div', { className: 'pr-progress', role: 'status', 'aria-live': 'polite', 'aria-busy': 'true' },
          h('div', { className: 'pr-spinner', 'aria-hidden': 'true' }),
          h('p', { className: 'pr-progress-text' }, text),
          h('div', { className: 'pr-progress-bar', role: 'progressbar', 'aria-label': text, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(Math.min(1, Math.max(0, fraction)) * 100) },
            h('div', { className: 'pr-progress-fill', style: { width: `${Math.round(Math.min(1, Math.max(0, fraction)) * 100)}%` } })))
      }

      function renderNotice() {
        if (actionError) {
          return h('div', { className: 'pr-banner', 'data-tone': 'error', role: 'alert' },
            h('span', { className: 'pr-banner-title' }, actionError))
        }
        if (notice) {
          return h('div', { className: 'pr-banner', 'data-tone': notice.tone, role: notice.tone === 'error' ? 'alert' : 'status', 'aria-live': 'polite' },
            h('div', { className: 'pr-banner-main' },
              h('span', { className: 'pr-banner-title' }, notice.text),
              notice.detail ? h('p', { className: 'pr-banner-sub pr-mono' }, notice.detail) : null),
            notice.path ? h('div', { className: 'pr-actions' }, h('button', {
              type: 'button', className: 'pr-button', onClick: () => copyText(notice.path, notice.copyKey || 'notice'),
            }, copied === (notice.copyKey || 'notice') ? t('copied') : t('copy'))) : null)
        }
        if (state && state.scanError && !state.scanning) {
          return h('div', { className: 'pr-banner', 'data-tone': 'error', role: 'alert' },
            h('span', { className: 'pr-banner-title' }, fill(t('scanFailed'), { message: state.scanError.message })))
        }
        return null
      }

      function renderCatalogBanner(activeReport) {
        if (!activeReport || !activeReport.catalog) return null
        const catalog = activeReport.catalog
        if (catalog.status === 'unavailable') {
          return h('div', { className: 'pr-banner', 'data-tone': 'warn', role: 'status' },
            h('span', { className: 'pr-banner-title' }, fill(t('catalogUnavailable'), { detail: catalog.error || '' })))
        }
        if (catalog.stale) {
          return h('div', { className: 'pr-banner', 'data-tone': 'warn', role: 'status' },
            h('span', { className: 'pr-banner-title' }, fill(t('catalogStale'), { error: catalog.error || '' })))
        }
        return null
      }

      function savedFor(packageName, version) {
        const downloads = state && Array.isArray(state.downloads) ? state.downloads : []
        return downloads.find(record => record.exists !== false
          && record.packageName === packageName && record.version === version) || null
      }

      function renderSaved(record) {
        if (!record || !record.packageDir) return null
        const key = `inline-${record.tarballPath}`
        return h('div', { className: 'pr-saved' },
          h('div', { className: 'pr-saved-row' },
            h('span', { className: 'pr-saved-label' }, fill(t('savedInline'), { path: '' }).trim()),
            h('button', {
              type: 'button', className: 'pr-link pr-saved-copy',
              onClick: () => copyText(record.packageDir, key),
            }, copied === key ? t('copied') : t('copy'))),
          h('code', { className: 'pr-saved-path', title: record.packageDir }, record.packageDir))
      }

      function renderCandidate(item, candidate) {
        const key = `${item.name}::${candidate.packageName}@${candidate.version}`
        const isBusy = busy === key
        const saved = savedFor(candidate.packageName, candidate.version)
        const description = isChinese ? (candidate.descriptionZh || candidate.descriptionEn) : (candidate.descriptionEn || candidate.descriptionZh)
        const confidenceKey = candidate.confidence === 'high' ? 'confidenceHigh' : candidate.confidence === 'medium' ? 'confidenceMedium' : 'confidenceLow'
        const sourceUrl = candidate.pageUrl || candidate.repoUrl
        const compatibility = candidate.compatibility || {}
        const concepts = candidate.concepts || []
        const shownConcepts = concepts.slice(0, 3)
        const hiddenConcepts = concepts.length - shownConcepts.length
        const hasDirectRepair = Boolean(item.directUpdate && item.directUpdate.best && item.directUpdate.best.version)
        const buttonLabel = isBusy ? t('downloading') : saved ? t('redownload') : t('downloadCandidate')
        return h('li', { className: 'pr-candidate', key },
          h('div', { className: 'pr-candidate-main' },
            h('div', { className: 'pr-candidate-title' },
              h('span', null, candidate.title || candidate.packageName),
              h('span', { className: 'pr-candidate-id' }, `${candidate.packageName}@${candidate.version}`),
              h('span', { className: 'pr-badge', 'data-tone': toneForCompatibility(candidate) },
                compatibility.kind === 'declared' ? t('alternativesDeclared') : t('alternativesUndeclared'))),
            description ? h('p', { className: 'pr-candidate-desc', title: description }, description) : null,
            concepts.length > 0 ? h('div', { className: 'pr-reasons' },
              h('span', null, fill(t('alternativesBasis'), { reasons: '' }).trim()),
              shownConcepts.map(concept => h('span', { className: 'pr-chip', key: concept.id }, conceptLabel(concept, isChinese))),
              hiddenConcepts > 0 ? h('span', { className: 'pr-chip' }, `+${hiddenConcepts}`) : null,
              candidate.matchPercent ? h('span', null, `· ${fill(t('alternativesPercent'), { percent: candidate.matchPercent })}`) : null) : null,
            candidate.fellBackFromLatestTag && candidate.latestVersion ? h('p', { className: 'pr-alt-note' },
              fill(t('alternativesFallback'), { latest: candidate.latestVersion, version: candidate.version })) : null,
            renderSaved(saved)),
          h('div', { className: 'pr-candidate-action' },
            h('div', { className: 'pr-actions' },
              saved ? h('span', { className: 'pr-badge', 'data-tone': 'success' }, t('downloadedBadge')) : null,
              h('button', {
                type: 'button', className: hasDirectRepair ? 'pr-button' : 'pr-button pr-primary', disabled: Boolean(busy),
                onClick: () => downloadTarget(candidate.packageName, candidate.version, item.name, key),
                'aria-label': `${buttonLabel} ${candidate.packageName}@${candidate.version}`,
              }, buttonLabel)),
            h('div', { className: 'pr-candidate-links' },
              h('span', { className: 'pr-badge', 'data-tone': candidate.confidence === 'low' ? 'neutral' : 'brand' }, t(confidenceKey)),
              sourceUrl ? h('a', { className: 'pr-link', href: sourceUrl, target: '_blank', rel: 'noreferrer noopener' }, t('viewSource')) : null)))
      }

      function renderAlternatives(item) {
        const alternatives = item.alternatives || []
        const altState = item.alternativesState || { status: 'not-searched' }
        const broken = ['incompatible', 'error', 'load-error'].includes(item.compatibility?.code)
        const shouldShow = broken || (altState && altState.status !== 'not-searched')
        if (!shouldShow) {
          return h('div', { className: 'pr-direct' },
            h('p', { className: 'pr-direct-text', 'data-tone': 'muted' }, t('alternativesNote')),
            h('div', { className: 'pr-actions' }, h('button', {
              type: 'button', className: 'pr-button',
              disabled: Boolean(altBusy) || Boolean(busy),
              onClick: () => findAlternatives(item.name),
            }, altBusy === item.name ? t('alternativesSearching') : t('alternativesFind'))))
        }
        if (altBusy === item.name && alternatives.length === 0) {
          return h('div', { className: 'pr-alt' },
            h('div', { className: 'pr-alt-head' }, h('h4', { className: 'pr-alt-title' }, t('alternativesTitle'))),
            h('p', { className: 'pr-alt-note', role: 'status' }, t('alternativesSearching')))
        }
        const hasAlternatives = alternatives.length > 0
        const failed = altState && altState.status === 'error'
        const none = altState && altState.status === 'none'
        const retryable = failed || none || (altState && (altState.status === 'not-searched' || (altState.status === 'ready' && !hasAlternatives)))
        return h('div', { className: 'pr-alt' },
          h('div', { className: 'pr-alt-head' },
            h('h4', { className: 'pr-alt-title' }, t('alternativesTitle')),
            h('p', { className: 'pr-alt-note' }, t('alternativesNote'))),
          hasAlternatives ? h('ul', { className: 'pr-candidates' }, alternatives.map(candidate => renderCandidate(item, candidate))) : null,
          failed ? h('p', { className: 'pr-direct-text', 'data-tone': 'error', role: 'alert' }, fill(t('alternativesError'), { message: altState.error || '' })) : null,
          none && !hasAlternatives ? h('p', { className: 'pr-alt-note' }, t('alternativesEmpty')) : null,
          retryable ? h('div', { className: 'pr-actions' }, h('button', {
            type: 'button', className: 'pr-link', disabled: Boolean(altBusy) || Boolean(busy),
            onClick: () => findAlternatives(item.name),
          }, altBusy === item.name ? t('alternativesSearching') : t('alternativesRefind'))) : null)
      }

      function renderDirect(item) {
        const direct = item.directUpdate || {}
        const best = direct.best
        if (best && best.version) {
          const key = `${item.name}::update@${best.version}`
          const isBusy = busy === key
          const saved = savedFor(item.name, best.version)
          const repair = item.status === 'repair' && item.compatibility?.code === 'incompatible'
          const textKey = !item.enabled ? 'directDisabledUpdate' : repair ? 'directRepair' : 'directUpdate'
          const buttonLabel = isBusy ? t('downloading') : saved ? t('redownload') : t('downloadUpdate')
          return h(React.Fragment, null,
            h('div', { className: 'pr-direct' },
              h('p', { className: 'pr-direct-text' }, fill(t(textKey), { version: best.version })),
              h('div', { className: 'pr-actions' },
                saved ? h('span', { className: 'pr-badge', 'data-tone': 'success' }, t('downloadedBadge')) : null,
                h('button', {
                  type: 'button', className: 'pr-button pr-primary', disabled: Boolean(busy) || scanning,
                  onClick: () => downloadTarget(item.name, best.version, item.name, key),
                  'aria-label': `${buttonLabel} ${item.name}@${best.version}`,
                }, buttonLabel))),
            renderSaved(saved))
        }
        let text = null
        let tone = 'muted'
        if (direct.status === 'local') text = t('directLocal')
        else if (direct.status === 'git') text = t('directGit')
        else if (direct.status === 'error') { text = fill(t('directError'), { reason: direct.reason || direct.problem || '' }); tone = 'warn' }
        else if (direct.status === 'current') text = t('directCurrent')
        else if (direct.status === 'blocked') {
          const latest = direct.latest && direct.latest.version ? direct.latest.version : ''
          text = fill(t(BLOCKED[direct.blockedReason] || 'directBlockedOther'), { version: latest })
          tone = 'warn'
        } else text = direct.reason || ''
        if (!text) return null
        return h('div', { className: 'pr-direct' },
          h('p', { className: 'pr-direct-text', 'data-tone': tone }, text))
      }

      function renderItem(item) {
        const meta = STATUS[item.status] || { key: 'statusOk', tone: 'neutral' }
        const compat = item.compatibility || {}
        const reqs = Object.entries(compat.requirements || {}).map(([name, range]) => `${name}: ${range}`).join('；')
        const diagnostic = compat.diagnostic
        return h('li', { className: 'pr-item', key: item.name, 'data-status': item.status },
          h('div', { className: 'pr-row' },
            h('div', { className: 'pr-avatar', 'aria-hidden': 'true' }, String(item.title || item.name || '?').trim().charAt(0).toUpperCase()),
            h('div', { className: 'pr-main' },
              h('div', { className: 'pr-title-row' },
                h('h3', { className: 'pr-name' }, item.title || item.name),
                h('span', { className: 'pr-badge', 'data-tone': meta.tone }, t(meta.key))),
              h('div', { className: 'pr-meta-row' },
                h('span', { className: 'pr-mono' }, item.name),
                h('span', null, `v${item.version}`),
                h('span', null, item.enabled ? t('enabled') : t('disabled'))),
              item.description ? h('p', { className: 'pr-desc', title: item.description }, item.description) : null,
              reqs ? h('p', { className: 'pr-req' }, t('requirements').split('{requirements}')[0], h('code', null, reqs)) : null,
              diagnostic ? h('p', { className: 'pr-diag', title: diagnostic }, `${t('diagnostics')}: ${diagnostic}`) : null)),
          renderDirect(item),
          renderAlternatives(item))
      }

      function renderDownloads(activeState) {
        const downloads = activeState.downloads || []
        const root = activeState.storage?.downloadRoot || ''
        return h('section', { className: 'pr-downloads', 'aria-labelledby': 'pr-downloads-heading' },
          h('div', { className: 'pr-downloads-head' },
            h('h3', { className: 'pr-section-title', id: 'pr-downloads-heading' }, fill(t('downloadsTitle'), { n: downloads.length })),
            h('div', { className: 'pr-actions' },
              h('span', { className: 'pr-toolbar-note' }, t('downloadsFolder')),
              h('button', {
                type: 'button', className: 'pr-button', onClick: () => copyText(root, 'download-root'),
                disabled: !root,
              }, copied === 'download-root' ? t('copied') : t('copy')))),
          root ? h('div', { className: 'pr-folder-row' }, h('span', { className: 'pr-folder-path pr-mono' }, root)) : null,
          downloads.length === 0 ? h('div', { className: 'pr-empty' }, t('downloadsEmpty')) :
            h('ul', { className: 'pr-download-list' }, downloads.map((record) => {
              const algorithm = String(record.integrity?.algorithm || '').toUpperCase()
              let title
              if (record.kind === 'update' && record.fromVersion) title = fill(t('downloadsUpdate'), { from: record.fromVersion, version: record.version })
              else if (record.requestedFor) title = fill(t('downloadsReplacement'), { name: record.requestedFor, version: record.version })
              else title = fill(t('downloadsReplacementGeneric'), { version: record.version })
              const pkgKey = `pkg-${record.tarballPath}`
              const tgzKey = `tgz-${record.tarballPath}`
              return h('li', { className: 'pr-download', key: record.id || `${record.packageName}@${record.version}` },
                h('div', { className: 'pr-download-main' },
                  h('div', { className: 'pr-download-title' },
                    h('span', null, `${record.packageName}@${record.version}`),
                    h('span', { className: 'pr-badge', 'data-tone': 'success' }, fill(t('downloadsVerified'), { algorithm: algorithm || 'integrity' })),
                    h('span', { className: 'pr-toolbar-note' }, title)),
                  record.exists === false ? h('p', { className: 'pr-missing' }, t('downloadsMissing')) : null,
                  h('span', { className: 'pr-label' }, t('downloadsPackageDir')),
                  h('code', { className: 'pr-path' }, record.packageDir || '—'),
                  h('span', { className: 'pr-label' }, t('downloadsTarball')),
                  h('code', { className: 'pr-path' }, record.tarballPath || '—'),
                  h('p', { className: 'pr-alt-note' }, `${formatTime(record.downloadedAt, language)} · ${record.tarballBytes ? `${Math.round(record.tarballBytes / 1024)} KB` : ''}`)),
                h('div', { className: 'pr-download-actions' },
                  h('button', { type: 'button', className: 'pr-button', disabled: !record.packageDir, onClick: () => copyText(record.packageDir, pkgKey) }, copied === pkgKey ? t('copied') : `${t('copy')} · ${t('downloadsPackageDir')}`),
                  h('button', { type: 'button', className: 'pr-button', disabled: !record.tarballPath, onClick: () => copyText(record.tarballPath, tgzKey) }, copied === tgzKey ? t('copied') : `${t('copy')} · ${t('downloadsTarball')}`)))
            })),
          h('p', { className: 'pr-alt-note' }, t('downloadsHint')))
      }

      function renderBody(activeState, activeReport) {
        const items = activeReport.items || []
        const summary = activeReport.summary || {}
        const attentionCount = Number(summary.needsAttention ?? 0)
        const errors = Number(summary.errors ?? 0)
        const filtered = filter === 'all' ? items : items.filter(item => item.status !== 'ok' && item.status !== 'disabled')
        const lastChecked = activeReport.checkedAt ? formatTime(activeReport.checkedAt, language) : '—'
        return h(React.Fragment, null,
          h('div', { className: 'pr-summary' },
            h('div', { className: 'pr-stat' },
              h('span', { className: 'pr-stat-value' }, String(summary.total ?? items.length)),
              h('span', { className: 'pr-stat-label' }, t('statsInstalled'))),
            h('div', { className: 'pr-stat', 'data-tone': Number(summary.incompatible || 0) + errors > 0 ? 'bad' : 'neutral' },
              h('span', { className: 'pr-stat-value' }, String(Number(summary.incompatible ?? 0) + errors)),
              h('span', { className: 'pr-stat-label' }, t('statsIncompatible')),
              errors > 0 ? h('span', { className: 'pr-stat-label' }, fill(t('statsErrorsNote'), { n: errors })) : null),
            h('div', { className: 'pr-stat', 'data-tone': Number(summary.updatesAvailable || 0) > 0 ? 'brand' : 'neutral' },
              h('span', { className: 'pr-stat-value' }, String(summary.updatesAvailable ?? 0)),
              h('span', { className: 'pr-stat-label' }, t('statsUpdates'))),
            h('div', { className: 'pr-stat', 'data-tone': Number(summary.replacementsReady || 0) > 0 ? 'good' : 'neutral' },
              h('span', { className: 'pr-stat-value' }, String(summary.replacementsReady ?? 0)),
              h('span', { className: 'pr-stat-label' }, t('statsReplacements')))),
          h('p', { className: 'pr-notice' }, fill(t('notice'), { version: activeReport.runtimeVersion || activeState.runtimeVersion || '' })),
          renderCatalogBanner(activeReport),
          h('div', { className: 'pr-toolbar' },
            h('div', { className: 'pr-tabs', role: 'group', 'aria-label': t('title') },
              h('button', { type: 'button', className: 'pr-filter', 'aria-pressed': filter === 'attention', onClick: () => setFilter('attention') }, fill(t('filterAttention'), { n: attentionCount })),
              h('button', { type: 'button', className: 'pr-filter', 'aria-pressed': filter === 'all', onClick: () => setFilter('all') }, fill(t('filterAll'), { n: items.length }))),
            h('span', { className: 'pr-toolbar-note' }, fill(t('meta'), { version: activeReport.runtimeVersion, time: lastChecked }))),
          filtered.length === 0 ? h('div', { className: 'pr-empty' }, items.length === 0 ? t('listEmpty') : t('filterEmpty')) :
            h('ul', { className: 'pr-list' }, filtered.map(item => renderItem(item))),
          renderDownloads(activeState),
          h('p', { className: 'pr-footer' }, t('footer')))
      }

      function renderShell(content) {
        const runtimeVersion = state && state.runtimeVersion ? state.runtimeVersion : ''
        const lastChecked = report && report.checkedAt ? formatTime(report.checkedAt, language) : ''
        const meta = runtimeVersion
          ? (lastChecked ? fill(t('meta'), { version: runtimeVersion, time: lastChecked }) : fill(t('meta'), { version: runtimeVersion, time: t('neverChecked') }))
          : t('metaUnknown')
        return h('section', { className: 'pr-root', 'aria-label': t('title') },
          h('style', null, CSS),
          h('header', { className: 'pr-header' },
            h('div', { className: 'pr-heading' },
              h('h2', { className: 'pr-title' }, t('title')),
              h('p', { className: 'pr-subtitle' }, t('subtitle')),
              h('p', { className: 'pr-meta' }, meta)),
            h('div', { className: 'pr-header-actions' },
              h('button', {
                type: 'button', className: 'pr-button pr-primary', disabled: scanning || !state,
                onClick: () => startScan(true), 'aria-busy': scanning ? 'true' : 'false',
              }, scanning ? t('checking') : t('refresh')))),
          content)
      }

      if (!state && loadError) {
        return renderShell(h('div', { className: 'pr-banner', 'data-tone': 'error', role: 'alert' },
          h('span', { className: 'pr-banner-title' }, fill(t('loadFailed'), { message: loadError })),
          h('button', { type: 'button', className: 'pr-button', onClick: refresh }, t('retry'))))
      }
      if (!state) {
        return renderShell(h('div', { className: 'pr-progress', role: 'status', 'aria-busy': 'true' },
          h('div', { className: 'pr-spinner', 'aria-hidden': 'true' }),
          h('p', { className: 'pr-progress-text' }, t('preparing'))))
      }
      const banner = renderNotice()
      let content
      if (!report) {
        if (scanning) {
          content = h(React.Fragment, null, banner, renderProgress(null))
        } else {
          const interrupted = Boolean(loadError || actionError || (state.scanError && state.scanError.message) || !state.runtimeVersion)
          content = h(React.Fragment, null,
            banner,
            loadError ? h('div', { className: 'pr-banner', 'data-tone': 'error', role: 'alert' }, fill(t('loadFailed'), { message: loadError })) : null,
            interrupted
              ? h('div', { className: 'pr-empty' },
                h('p', { className: 'pr-alt-note', style: { margin: '0 0 10px' } }, state.runtimeVersion ? t('readyToRetry') : t('runtimeUnknownError')),
                h('button', { type: 'button', className: 'pr-button pr-primary', onClick: () => startScan(false) }, t('checkNow')))
              : h('div', { className: 'pr-progress', role: 'status', 'aria-busy': 'true' },
                h('div', { className: 'pr-spinner', 'aria-hidden': 'true' }),
                h('p', { className: 'pr-progress-text' }, t('preparing'))))
        }
      } else {
        content = h(React.Fragment, null,
          banner,
          loadError ? h('div', { className: 'pr-banner', 'data-tone': 'error', role: 'alert' }, fill(t('loadFailed'), { message: loadError })) : null,
          scanning ? renderProgress(report) : null,
          renderBody(state, report))
      }
      return renderShell(content)
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-plugin-rescue: locale dictionaries')
        const t = ctx.locale.bind(NS)
        const getLocale = () => ctx.locale.getSnapshot().active
        ctx.slots.inject('plugins.tab', () => ctx.slots.register({
          name: 'plugins.tab',
          id: 'plugin-rescue',
          order: 20,
          label: () => t('tab'),
          locale: NS,
          inject: () => ({ t, getLocale }),
        }, RescuePanel))
      },
    }
  },
})
