/**
 * Pure compatibility, version selection and similarity logic for Plugin Rescue.
 * No filesystem or network access lives here, so every decision can be unit-tested.
 */
import semver from 'semver'

const OWN = Object.prototype.hasOwnProperty

export class RescueError extends Error {
  constructor(message, options = {}) {
    super(message)
    this.name = 'RescueError'
    this.code = options.code ?? 'rescue-error'
    this.status = options.status ?? 400
  }
}

export function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function hasOwn(value, key) {
  return isRecord(value) && OWN.call(value, key)
}

/** npm package names we are willing to put in a registry URL or a local path. */
export function isValidPackageName(value) {
  return typeof value === 'string'
    && value.length > 0
    && value.length <= 214
    && /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/i.test(value)
    && !value.includes('..')
}

export function isExactVersion(value) {
  return typeof value === 'string' && value.length <= 128 && semver.valid(value) !== null
}

export function compareVersionsDesc(left, right) {
  return semver.rcompare(left, right)
}

export function isNewerVersion(candidate, current) {
  try {
    return semver.valid(candidate) !== null && semver.valid(current) !== null && semver.gt(candidate, current)
  } catch {
    return false
  }
}

function objectField(manifest, field) {
  if (!hasOwn(manifest, field)) return {}
  const value = manifest[field]
  if (!isRecord(value)) throw new Error(`Plugin manifest ${field} must be an object`)
  return value
}

function dshRangeSatisfied(runtimeVersion, range) {
  return typeof range === 'string' && range.trim() !== ''
    && semver.satisfies(runtimeVersion, range, { includePrerelease: true })
}

/**
 * Mirror the DSH gate: an own engines.dsh range decides alone, otherwise every
 * @deepseek-ai/dsh or @deepseek-ai/dsh-* peer must match. Prereleases participate.
 * Unlike the throw-on-malformed DSH helper, a malformed manifest becomes an
 * explicit incompatible result so the UI can show why it was rejected.
 */
export function evaluateCandidateCompatibility(manifest, runtimeVersion) {
  if (typeof runtimeVersion !== 'string' || semver.valid(runtimeVersion) === null) {
    return {
      accepted: false,
      kind: 'incompatible',
      runtimeVersion: runtimeVersion ?? null,
      requirements: {},
      declaration: null,
      reason: '当前 DSH 版本未知，无法验证兼容性',
    }
  }
  try {
    const engines = objectField(manifest, 'engines')
    if (hasOwn(engines, 'dsh')) {
      const range = engines.dsh
      if (typeof range !== 'string') throw new Error('Plugin manifest engines.dsh must be a string')
      const ok = dshRangeSatisfied(runtimeVersion, range)
      return {
        accepted: ok,
        kind: ok ? 'declared' : 'incompatible',
        runtimeVersion,
        requirements: { 'engines.dsh': range },
        declaration: 'engines.dsh',
        ...(ok ? {} : { reason: `engines.dsh 要求 ${range}，当前为 ${runtimeVersion}` }),
      }
    }

    if (!hasOwn(manifest, 'peerDependencies')) {
      return { accepted: true, kind: 'undeclared', runtimeVersion, requirements: {}, declaration: null }
    }
    const peers = objectField(manifest, 'peerDependencies')
    const requirements = {}
    let declaredCount = 0
    for (const [name, rawRange] of Object.entries(peers)) {
      if (name !== '@deepseek-ai/dsh' && !name.startsWith('@deepseek-ai/dsh-')) continue
      if (typeof rawRange !== 'string') {
        throw new Error(`Plugin manifest peerDependencies[${JSON.stringify(name)}] must be a string`)
      }
      declaredCount += 1
      const range = ['workspace:^', 'workspace:~', 'workspace:*'].includes(rawRange)
        ? runtimeVersion
        : rawRange
      if (!dshRangeSatisfied(runtimeVersion, range)) requirements[name] = rawRange
    }
    if (declaredCount === 0) {
      return { accepted: true, kind: 'undeclared', runtimeVersion, requirements: {}, declaration: null }
    }
    const accepted = Object.keys(requirements).length === 0
    return {
      accepted,
      kind: accepted ? 'declared' : 'incompatible',
      runtimeVersion,
      requirements,
      declaration: 'peerDependencies',
      ...(accepted ? {} : { reason: `DSH peer 依赖不满足，当前为 ${runtimeVersion}` }),
    }
  } catch (error) {
    return {
      accepted: false,
      kind: 'incompatible',
      runtimeVersion,
      requirements: {},
      declaration: null,
      reason: `清单声明无法校验：${error instanceof Error ? error.message : String(error)}`,
    }
  }
}

export function requirementText(compatibility) {
  if (!compatibility || !compatibility.requirements) return ''
  return Object.entries(compatibility.requirements).map(([name, range]) => `${name}: ${range}`).join('；')
}

/** The manifest subset kept in scan reports and download records. */
export function manifestFacts(manifest, fallbackVersion) {
  const source = isRecord(manifest) ? manifest : {}
  const result = {
    name: typeof source.name === 'string' ? source.name : undefined,
    version: typeof source.version === 'string' ? source.version : fallbackVersion,
  }
  if (hasOwn(source, 'engines')) result.engines = source.engines
  if (hasOwn(source, 'peerDependencies')) result.peerDependencies = source.peerDependencies
  if (isRecord(source.dsh)) {
    result.dsh = {}
    if (hasOwn(source.dsh, 'bundle')) result.dsh.bundle = source.dsh.bundle
  }
  if (typeof source.description === 'string') result.description = source.description.slice(0, 2000)
  return result
}

/**
 * Pick the best version of one package that DSH would actually accept.
 * Prefer the dist-tag `latest` when eligible, else the newest stable eligible
 * version, else the newest eligible prerelease. Deprecated and non-bundle
 * publishes are never selected. Returns null when nothing qualifies.
 */
export function selectCompatibleVersion(packument, runtimeVersion) {
  const versions = isRecord(packument?.versions) ? packument.versions : {}
  const distTags = isRecord(packument?.['dist-tags']) ? packument['dist-tags'] : {}
  const versionKeys = Object.keys(versions)
    .filter(version => semver.valid(version) !== null)
    .sort(compareVersionsDesc)
  const considered = []
  const all = versionKeys.map((version) => {
    const raw = isRecord(versions[version]) ? versions[version] : {}
    const manifest = manifestFacts(raw, version)
    manifest.name = typeof raw.name === 'string' ? raw.name : packument?.name
    const compatibility = evaluateCandidateCompatibility(raw, runtimeVersion)
    const bundle = isRecord(raw.dsh) && isRecord(raw.dsh.bundle)
    const deprecated = typeof raw.deprecated === 'string' && raw.deprecated !== '' ? raw.deprecated : undefined
    const prerelease = semver.prerelease(version) !== null
    const tags = Object.entries(distTags).filter(([, tagged]) => tagged === version).map(([tag]) => tag)
    const entry = {
      version,
      manifest,
      compatibility,
      bundle,
      ...(deprecated ? { deprecated } : {}),
      prerelease,
      tags,
      wasLatestTag: distTags.latest === version,
    }
    considered.push(entry)
    return entry
  })
  const eligible = all.filter(entry => entry.bundle && entry.compatibility.accepted && !entry.deprecated)
  let chosen = eligible.find(entry => entry.wasLatestTag)
    ?? eligible.find(entry => !entry.prerelease)
    ?? eligible[0]
  const latestTag = typeof distTags.latest === 'string' && semver.valid(distTags.latest) !== null
    ? distTags.latest
    : null
  const latestPublished = latestTag && all.some(entry => entry.version === latestTag)
    ? latestTag
    : (versionKeys[0] ?? null)

  if (chosen === undefined) {
    let reason = 'no-eligible-version'
    if (all.length === 0) reason = 'no-published-version'
    else if (!all.some(entry => entry.bundle)) reason = 'no-bundle-version'
    else if (!all.some(entry => entry.bundle && entry.compatibility.accepted)) reason = 'no-compatible-version'
    else reason = 'only-deprecated-or-prerelease-ineligible'
    return {
      version: null,
      manifest: null,
      compatibility: null,
      latestVersion: latestPublished,
      latestTag,
      checkedVersions: all.length,
      eligibleVersions: eligible.length,
      reason,
    }
  }

  return {
    version: chosen.version,
    manifest: chosen.manifest,
    compatibility: chosen.compatibility,
    prerelease: chosen.prerelease,
    tags: chosen.tags,
    latestVersion: latestPublished,
    latestTag,
    checkedVersions: all.length,
    eligibleVersions: eligible.length,
    fellBackFromLatestTag: latestTag !== null && chosen.version !== latestTag,
    ...(chosen.deprecated ? { deprecated: chosen.deprecated } : {}),
  }
}

/** Select an already-published newer version from DSH pluginManager.listVersions(). */
export function chooseBestListedVersion(versions) {
  if (!Array.isArray(versions)) return null
  const eligible = versions.filter(version =>
    isRecord(version)
    && typeof version.version === 'string'
    && semver.valid(version.version) !== null
    && version.bundle === true
    && version.incompatible === undefined
    && (version.deprecated === undefined || version.deprecated === ''))
    .sort((left, right) => compareVersionsDesc(left.version, right.version))
  return eligible.find(version => version.prerelease !== true) ?? eligible[0] ?? null
}

export function blockedUpdateReason(latest) {
  if (!isRecord(latest)) return 'unavailable'
  if (latest.incompatible !== undefined) return 'incompatible'
  if (latest.bundle !== true) return 'not-bundle'
  if (typeof latest.deprecated === 'string' && latest.deprecated !== '') return 'deprecated'
  return 'ineligible'
}

// ---------------------------------------------------------------------------
// Functional similarity
// ---------------------------------------------------------------------------

// Each concept is a bilingual functional intent. Matching is based on public
// descriptions/titles, not on claimed equivalence: the UI always labels these
// candidates as functionally similar alternatives for the user to inspect.
export const CONCEPTS = [
  { id: 'pet', label: '桌宠 / 宠物', weight: 3, patterns: [/\b(desktop pet|virtual pet|virtual companion|tamagotchi|mascot|pet simulator)\b/, /桌宠|桌寵|桌面宠物|桌面寵物|电子宠物|電子寵物|养一只|养一只|养成|鯨魚娘|鲸鱼娘/] },
  { id: 'wallpaper', label: '壁纸 / 动态背景', weight: 3, patterns: [/\b(wallpaper|live wallpaper|video background|dynamic background|video wallpaper)\b/, /壁纸|壁紙|桌布|动态背景|背景视频|视频背景|壁纸库/] },
  { id: 'wallpaper-engine', label: 'Wallpaper Engine 壁纸联动', weight: 4, patterns: [/wallpaper[ -]?engine|\bwallpaper_scan\b|we\s*壁纸|壁纸引擎|壁紙引擎/] },
  { id: 'plugin-market', label: '插件市场 / 商店', weight: 3, patterns: [/\b(plugin market|plugin marketplace|plugin store|plugin catalog|plugin catalogue|plugin manager|plugin index|plugin directory|extension market)\b/, /插件市场|插件市場|插件商店|插件商城|插件目录|插件仓库|插件索引|插件管理面板/] },
  { id: 'dsh-plugin-market', label: 'DSH 社区插件市场', weight: 6, patterns: [/(?:dsh|deepseek harness)[^\n]{0,42}(?:plugin market|plugin marketplace|plugin store|plugin catalog|plugin index|plugin directory)|(?:plugin market|plugin marketplace|plugin store|plugin catalog|plugin index|plugin directory)[^\n]{0,42}(?:deepseek harness|awesome-dsh-plugin|community plugins)|插件市场[^\n]{0,25}(?:dsh|deepseek harness)|(?:dsh|deepseek harness)[^\n]{0,25}插件市场|社区插件(?:市场|商店|目录)/] },
  { id: 'vscode-theme', label: 'VS Code 主题迁移', weight: 3, patterns: [/\bvs ?code\b|配色主题|颜色主题|色卡预览|color themes?|colour themes?/] },
  { id: 'mcp', label: 'MCP / 模型上下文协议', weight: 2, patterns: [/\bmcp\b|model context protocol/, /mcp|模型上下文协议/i] },
  { id: 'mcp-management', label: 'MCP 连接器 / 管理', weight: 3, patterns: [/\bmcp\b[^\n]{0,42}\b(connector|connectors|registry|manager|management|market|marketplace|hub|configuration|server manager|gateway)\b/, /\b(connect|attach|discover|manage|govern)\b[^\n]{0,28}\bmcp\b/, /mcp\s*(连接器|連接器|管理器|管理面板|管理入口|注册表|註冊表|市场|市場|网关|網關)/i] },
  { id: 'balance', label: '余额 / 额度', weight: 2, patterns: [/\b(balance|account balance|credit balance|credits|quota|top.?up)\b/, /余额|餘額|账户余额|充值|额度|餘額查詢|余额查询/] },
  { id: 'usage', label: '用量 / 费用统计', weight: 2, patterns: [/\b(token usage|token counter|token statistics|cost meter|cost tracking|api cost|spending|spend|pricing|billing|usage statistics|usage stats)\b/, /用量|消耗|费用|費用|花费|花費|计费|计費|峰谷|token\s*统计|token\s*統計|上下文占用/] },
  { id: 'floating-widget', label: '悬浮挂件 / 小窗', weight: 1.5, patterns: [/\b(widget|floating widget|floating ball|status orb|desktop overlay|mini window|floating window)\b/, /挂件|掛件|悬浮|懸浮|浮窗|浮球|右下角|桌面小窗|小鲸鱼|小鯨魚/] },
  { id: 'monitor', label: '状态 / 资源监控', weight: 2, patterns: [/\b(memory usage|system monitor|resource monitor|performance monitor|process monitor|task monitor|system status|status monitor|activity indicator|system resources)\b/, /任务监视|任務監視|资源监控|資源監控|系统监控|系統監控|性能监控|活動指示|活动指示|任务追踪|任務追蹤|待办|系統狀態|系统状态/] },
  { id: 'hardware-monitor', label: 'CPU / GPU 资源监控', weight: 3, patterns: [/cpu[^\n]{0,32}gpu|gpu[^\n]{0,32}cpu/, /(?:cpu|gpu|memory)[^\n]{0,18}(?:占用|使用率|使用量|温度|负载|监控|usage|monitor|load|temp)/, /资源占用|資源佔用|硬件监控|硬體監控|硬件监视/] },
  { id: 'mobile', label: '手机 / 移动端访问', weight: 3, patterns: [/\b(mobile|phone|tablet|android|ios|qr.?code|mobile app|mobile web|remote web ui|remote web)\b/, /手机|手機|平板|移动端|移動端|安卓|苹果|蘋果|扫码|掃碼|二维码|二維碼|移动界面/] },
  { id: 'remote', label: '远程访问 / 跨设备', weight: 2, patterns: [/\b(remote access|remote control|tunnel|cloudflare|relay|lan|local network|cross.?device|multi.?device|ssh)\b/, /远程|遠程|局域网|區域網|内网穿透|內網穿透|隧道|跨设备|跨設備|多设备|多設備/] },
  { id: 'skin-theme', label: '皮肤 / 主题外观', weight: 2, patterns: [/\b(theme|skin|color scheme|appearance|accent color|palette|skin center|theme pack)\b/, /换肤|換膚|皮肤|皮膚|主题|主題|外观|外觀|配色|强调色|強調色|主题包/] },
  { id: 'computer-use', label: '电脑控制 / 桌面自动化', weight: 3, patterns: [/\b(computer use|desktop automation|desktop control|screen control|windows automation|screen automation|gui automation|control (?:the )?(?:mouse|keyboard|computer)|operate (?:the )?(?:computer|desktop)|drive (?:the )?(?:computer|desktop))\b/, /电脑控制|電腦控制|电脑操作|電腦操作|桌面控制|桌面自动化|桌面自動化|操作电脑|操作電腦|操控电脑|操控電腦|控制鼠标|控制鼠標|模拟鼠标|模擬鼠標|模拟键盘|模擬鍵盤|截屏控制|远程操控桌面/] },
  { id: 'vision', label: '图像理解 / 视觉', weight: 2.5, patterns: [/\b(vision|image understanding|image recognition|screenshot understanding|visual understanding|image caption|ocr|multimodal|read images?)\b/, /识图|識圖|看图|看圖|图像理解|圖像理解|视觉理解|視覺理解|多模态|多模態|截图理解|图片理解|圖片理解/] },
  { id: 'scholar', label: '论文 / 文献科研', weight: 3, patterns: [/\b(research|academic|paper|papers|scholar|scholarly|literature|zotero|citation|citations|bibliograph|scientific)\b/, /科研|学术|學術|论文|論文|文献|文獻|引文|引用|学者|學者|知网|知網/] },
  { id: 'memory', label: '记忆 / 知识库', weight: 2.5, patterns: [/\b(memory|long.?term memory|remember|recall|knowledge base|knowledge graph|mem0)\b/, /记忆|記憶|长期记忆|長期記憶|知识库|知識庫/] },
  { id: 'documents', label: '文档 / 笔记 / 阅读', weight: 1.5, patterns: [/\b(notes?|markdown|document|documents|docs|office|word|excel|powerpoint|pptx|pdf|reader|reading|annotation|highlight)\b/, /笔记|筆記|文档|文檔|阅读|閱讀|标注|標註|高亮|办公|辦公|预览|預覽/] },
  { id: 'voice', label: '语音 / 朗读', weight: 2.5, patterns: [/\b(voice|speech|tts|asr|read aloud|read.?aloud|transcription|text.?to.?speech|speech.?to.?text|microphone|dictation|voice input)\b/, /语音|語音|朗读|朗讀|语音输入|語音輸入|语音识别|語音識別|语音合成|語音合成|念出来|字幕|发音/] },
  { id: 'translation', label: '翻译 / 双语', weight: 2, patterns: [/\b(translat|translate|translation|bilingual)\b/, /翻译|翻譯|双语|雙語/] },
  { id: 'connectors', label: '第三方平台连接器', weight: 2, patterns: [/\b(feishu|wecom|dingtalk|tencent meeting|notion|tencent docs|linear|lark|slack|discord|telegram|whatsapp|email connector)\b/, /飞书|飛書|企业微信|企業微信|钉钉|釘釘|腾讯会议|騰訊會議|腾讯文档|騰訊文檔|notion|linear/i] },
  { id: 'notifications', label: '通知 / 提醒', weight: 1.5, patterns: [/\b(notification|notifications|notify|alert|reminder|toast|push)\b/, /通知|提醒|警报|警報|推送/] },
  { id: 'terminal', label: '终端 / 命令行', weight: 2, patterns: [/\b(terminal|shell|pty|command line|bash|powershell)\b/, /终端|終端|命令行/] },
  { id: 'git', label: 'Git / 工作树', weight: 2, patterns: [/\b(git|github|gitlab|pull request|merge request|worktree|git diff|branch)\b/, /代码仓库|代碼倉庫|分支|合并请求|合併請求|工作树|工作樹|差异对比/] },
  { id: 'workflow', label: '工作流 / 自动化', weight: 2, patterns: [/\b(workflow|automation|automate|pipeline|orchestrat|scheduled task|scheduler|schedule)\b/, /工作流|自动化|自動化|编排|編排|定时任务|定時任務|计划任务/] },
  { id: 'agent-team', label: '子智能体 / 多智能体', weight: 2, patterns: [/\b(agent team|subagent|sub.?agent|delegate|multi.?agent|agent orchestration|parallel agents)\b/, /子智能体|子代理|多智能体|多智能體|智能体团队|代理团队|任务分派/] },
  { id: 'search', label: '搜索 / 检索', weight: 2, patterns: [/\b(web search|search engine|session search|conversation search|full.?text search|search)\b/, /搜索|检索|檢索|全文搜索|会话搜索/] },
  { id: 'browser', label: '浏览器 / 网页操作', weight: 2, patterns: [/\b(browser|chrome|edge|playwright|web automation|browse websites)\b/, /浏览器|瀏覽器|网页自动化|网页操作/] },
  { id: 'preview', label: '预览 / 渲染', weight: 1.5, patterns: [/\b(preview|renderer|viewer|markdown preview|html preview|latex|mermaid|chart)\b/, /预览|預覽|渲染器|渲染|图表/] },
  { id: 'files', label: '文件管理 / 浏览', weight: 1.5, patterns: [/\b(file manager|file tree|file explorer|workspace files|sidebar files|file browser)\b/, /文件管理|文件树|文件瀏覽|文件浏览|工作区文件/] },
  { id: 'calendar', label: '日程 / 会议', weight: 1.5, patterns: [/\b(calendar|appointment|meeting|schedule)\b/, /日历|日曆|日程|会议|會議|预约|預約/] },
  { id: 'games', label: '游戏 / 互动娱乐', weight: 1.8, patterns: [/\b(game|gameplay|rpg|puzzle|chess|minigame|roleplay)\b/, /游戏|遊戲|小游戏|围棋|象棋|塔罗|占卜|角色扮演/] },
  { id: 'health', label: '健康 / 习惯', weight: 1.8, patterns: [/\b(health|fitness|exercise|workout|sleep|hydration|posture)\b/, /健康|运动|運動|健身|睡眠|喝水|久坐/] },
  { id: 'security', label: '权限 / 安全防护', weight: 1.5, patterns: [/\b(security|permission|permissions|auth|sandbox|encrypt|privacy|guard|approval|firewall)\b/, /安全|权限|權限|鉴权|鑑權|沙箱|加密|隐私|隱私|审批|審批|防护/] },
  { id: 'developer-tools', label: '开发 / 调试工具', weight: 1.5, patterns: [/\b(developer|dev tools|lint|test runner|debug|debugging|code review|benchmark|profiler|source map|sdk)\b/, /开发工具|開發工具|调试|調試|代码审查|代碼審查|测试|測試|性能分析/] },
  { id: 'model-providers', label: '模型接入 / 服务商', weight: 2, patterns: [/\b(model provider|llm provider|openai.?compatible|ollama|lm studio|api key|model gateway|model gateway|models?)\b/, /模型接入|服务商|服務商|多模型|中转站|中轉站|本地模型|api\s*密钥|api\s*金鑰/] },
  { id: 'sessions', label: '会话 / 聊天管理', weight: 1.5, patterns: [/\b(session|conversation|chat|history|archive|sidebar|session list)\b/, /会话|會話|对话|對話|聊天|历史|歷史|归档|歸檔|侧边栏|側邊欄/] },
  { id: 'ui-customization', label: '界面美化 / 自定义', weight: 1, patterns: [/\b(sidebar|layout|font|rounded|compact|beautiful|beautify|decorat|animation|visual|glass|transparency|wallpaper)\b/, /美化|字体|字體|圆角|圓角|装饰|裝飾|动画|動畫|透明|毛玻璃|布局/] },
  { id: 'wsl', label: 'WSL / Windows 子系统', weight: 2, patterns: [/\b(wsl|windows subsystem for linux|linux distribution)\b/, /wsl|windows 子系统/] },
  { id: 'identity', label: '人格 / 角色形象', weight: 1.5, patterns: [/\b(identity|persona|character|roleplay|personality|companion|avatar)\b/, /人格|人设|人設|角色卡|角色形象|虚拟形象|虛擬形象/] },
  { id: 'status-tasks', label: '任务 / 状态跟踪', weight: 1.3, patterns: [/\b(status bar|status widget|status orb|status monitor|task tracker|todo|progress bar|task board)\b/, /状态球|狀態球|状态栏|任務追蹤|任务追踪|待办|待辦|进度条|進度條|任务看板/] },
]

// Primary capabilities must dominate broad toolboxes that also mention many
// secondary features (sessions, search, security, look and feel, ...).
const CONCEPT_WEIGHTS = {
  pet: 5,
  wallpaper: 4,
  'wallpaper-engine': 4,
  'plugin-market': 2.5,
  'dsh-plugin-market': 6,
  'vscode-theme': 3,
  mcp: 3,
  'mcp-management': 6,
  balance: 3,
  usage: 2,
  'floating-widget': 2,
  monitor: 2,
  'hardware-monitor': 4,
  mobile: 4,
  remote: 2,
  'skin-theme': 2.5,
  'computer-use': 5,
  vision: 4,
  scholar: 2.5,
  memory: 2,
  documents: 1,
  voice: 3,
  translation: 2,
  connectors: 2,
  notifications: 1.2,
  terminal: 2,
  git: 2,
  workflow: 1.8,
  'agent-team': 2,
  search: 1.1,
  browser: 1.2,
  preview: 0.8,
  files: 1,
  calendar: 1.5,
  games: 1.8,
  health: 1.8,
  security: 1.2,
  'developer-tools': 1.2,
  'model-providers': 1.2,
  sessions: 0.8,
  'ui-customization': 0.8,
  wsl: 2,
  identity: 1.2,
  'status-tasks': 1.2,
}

const GENERIC_NAME_TOKENS = new Set(['dsh', 'plugin', 'plugins', 'deepseek', 'harness', 'web', 'app', 'client', 'ui', 'ai', 'pro', 'plus', 'tool', 'tools'])
const EN_STOP = new Set([
  'the', 'and', 'for', 'with', 'you', 'your', 'this', 'that', 'from', 'into', 'are', 'can', 'can', 'will', 'have', 'has', 'not', 'all',
  'use', 'using', 'used', 'add', 'adds', 'allow', 'allows', 'make', 'makes', 'more', 'most', 'any', 'one', 'two', 'new', 'based',
  'support', 'supports', 'supported', 'feature', 'features', 'plugin', 'plugins', 'deepseek', 'harness', 'dsh', 'web', 'desktop',
  'windows', 'macos', 'linux', 'user', 'users', 'setting', 'settings', 'config', 'configuration', 'option', 'options', 'default',
  'page', 'pages', 'panel', 'button', 'enabled', 'enable', 'disabled', 'disable', 'install', 'installed', 'installation', 'available',
  'without', 'inside', 'through', 'within', 'when', 'where', 'what', 'which', 'while', 'also', 'only', 'just', 'like', 'such',
  'your', 'their', 'them', 'then', 'than', 'there', 'here', 'will', 'would', 'should', 'could', 'about', 'after', 'before', 'over',
  'under', 'other', 'into', 'onto', 'each', 'every', 'some', 'any', 'own', 'out', 'off', 'via', 'per', 'its', 'it', 'is', 'to', 'in',
  'on', 'of', 'a', 'an', 'or', 'by', 'as', 'at', 'be', 'do', 'if', 'so', 'up', 'we', 'our',
])
const ZH_STOP = /插件|支持|功能|一个|一個|可以|通过|通過|用于|用於|使用|以及|并且|並且|进行|進行|提供|设置|設置|界面|页面|頁面|自动|自動|全部|所有|这个|這個|让你|讓你的|你的|我们|我們|以及|或者|包括|直接|实时|實時|本地|一键|一鍵/g

function normalizedText(...parts) {
  return parts.filter(part => typeof part === 'string' && part.length > 0).join(' \n ').normalize('NFKC').toLowerCase()
}

export function extractConcepts(text) {
  const found = new Map()
  for (const concept of CONCEPTS) {
    if (concept.patterns.some(pattern => pattern.test(text))) found.set(concept.id, CONCEPT_WEIGHTS[concept.id] ?? concept.weight)
  }
  return found
}

export function extractTerms(text) {
  const terms = new Set()
  for (const match of text.matchAll(/[a-z][a-z0-9]*(?:[-_][a-z0-9]+)*/g)) {
    const whole = match[0]
    if (whole.length >= 3 && !EN_STOP.has(whole) && !/^\d+$/.test(whole)) terms.add(whole)
    for (const part of whole.split(/[-_]/)) {
      if (part.length >= 3 && !EN_STOP.has(part) && !/^\d+$/.test(part)) terms.add(part)
    }
  }
  const cleanedHan = text.replace(ZH_STOP, ' ')
  for (const match of cleanedHan.matchAll(/[\u3400-\u9fff]+/g)) {
    const run = match[0]
    for (let i = 0; i + 2 <= run.length; i += 1) terms.add(run.slice(i, i + 2))
  }
  return terms
}

function catalogEntryText(entry) {
  return normalizedText(entry.name, entry.title, entry.npm, entry.descriptionZh, entry.descriptionEn, ...(entry.keywords ?? []))
}

/** Mutable derived index kept in memory only, never serialized to the cache. */
export function buildCatalogIndex(entries) {
  return entries.map(entry => {
    const text = catalogEntryText(entry)
    return { ...entry, _concepts: extractConcepts(text), _terms: extractTerms(text) }
  })
}

function descriptorProfile(installed) {
  const name = typeof installed.name === 'string' ? installed.name : ''
  const text = normalizedText(name, installed.title, installed.description, installed.descriptionEn, ...(installed.keywords ?? []))
  return {
    name,
    nameLower: name.toLowerCase(),
    concepts: extractConcepts(text),
    terms: extractTerms(text),
  }
}

function nameCoreTokens(name) {
  const withoutScope = name.toLowerCase().replace(/^@[^/]+\//, '')
  return withoutScope.split(/[^a-z0-9]+/).filter(token => token.length >= 2 && !GENERIC_NAME_TOKENS.has(token))
}

function round(value, digits = 4) {
  const scale = 10 ** digits
  return Math.round(value * scale) / scale
}

/**
 * Rank downloadable catalog entries by functional similarity to one installed
 * plugin. Returns metadata candidates; the service verifies live registry
 * compatibility and replaces the catalog version with the actual chosen one.
 */
export function rankAlternatives(installed, catalogIndex, options = {}) {
  const limit = Math.max(1, Math.min(Number(options.limit ?? 4), 20))
  const minimum = Number(options.minimumScore ?? 0.26)
  const installedNames = options.installedNames instanceof Set
    ? options.installedNames
    : new Set((options.installedNames ?? []).map(name => String(name).toLowerCase()))
  const profile = descriptorProfile(installed)
  installedNames.add(profile.nameLower)
  const installedNameTokens = new Set(nameCoreTokens(profile.name))
  const scored = []

  for (const candidate of catalogIndex) {
    if (!candidate || typeof candidate.npm !== 'string' || !isValidPackageName(candidate.npm)) continue
    const candidateLower = candidate.npm.toLowerCase()
    if (installedNames.has(candidateLower) || candidateLower === profile.nameLower) continue
    if (candidate.bundle === false) continue
    const candidateConcepts = candidate._concepts ?? extractConcepts(catalogEntryText(candidate))
    const candidateTerms = candidate._terms ?? extractTerms(catalogEntryText(candidate))
    if (candidateConcepts.size === 0 && profile.concepts.size === 0) continue

    let inter = 0
    let installedWeight = 0
    let candidateWeight = 0
    let sharedWeight = 0
    const sharedIds = []
    for (const [id, weight] of profile.concepts) {
      installedWeight += weight
      const candidateWeightValue = candidateConcepts.get(id)
      if (candidateWeightValue !== undefined) {
        sharedIds.push(id)
        sharedWeight += weight
        inter += Math.min(weight, candidateWeightValue)
      }
    }
    for (const weight of candidateConcepts.values()) candidateWeight += weight
    const extraCandidateWeight = Math.max(0, candidateWeight - sharedWeight)
    // How much of the installed capability is covered matters most; extra
    // capabilities in a broader alternative cost only a small penalty.
    const conceptScore = Math.min(1, (inter + 0.15 * sharedWeight) / (installedWeight + 0.48 * extraCandidateWeight + 0.001))
    const coverage = installedWeight > 0 ? sharedWeight / installedWeight : 0

    let sharedTerms = 0
    const sharedTermList = []
    for (const term of profile.terms) {
      if (candidateTerms.has(term)) {
        sharedTerms += 1
        if (sharedTermList.length < 6) sharedTermList.push(term)
      }
    }
    const lexical = profile.terms.size > 0
      ? sharedTerms / Math.max(3, Math.min(profile.terms.size, 20))
      : 0
    const candidateNameTokens = new Set(nameCoreTokens(candidate.npm))
    let sharedNameTokens = 0
    for (const token of installedNameTokens) if (candidateNameTokens.has(token)) sharedNameTokens += 1
    const nameBonus = Math.min(0.09, sharedNameTokens * 0.055)
    const score = Math.min(0.99, 0.82 * conceptScore + 0.14 * Math.min(1, lexical) + nameBonus)

    if (score < minimum) continue
    if (sharedIds.length === 0 && sharedTerms < 2 && sharedNameTokens === 0) continue
    const sortedShared = sharedIds
      .map(id => CONCEPTS.find(concept => concept.id === id))
      .filter(Boolean)
      .sort((left, right) => right.weight - left.weight)
    scored.push({
      packageName: candidate.npm,
      catalogName: candidate.name,
      title: candidate.title || candidate.npm,
      descriptionZh: candidate.descriptionZh ?? '',
      descriptionEn: candidate.descriptionEn ?? '',
      category: candidate.category ?? [],
      repoUrl: candidate.repoUrl ?? null,
      pageUrl: candidate.pageUrl ?? null,
      catalogVersion: candidate.version ?? null,
      stars: candidate.stars ?? null,
      downloads: candidate.downloads ?? null,
      score: round(score, 3),
      matchPercent: Math.round(score * 100),
      confidence: score >= 0.58 && coverage >= 0.5 ? 'high' : score >= 0.36 ? 'medium' : 'low',
      concepts: sortedShared.map(concept => ({ id: concept.id, label: concept.label })),
      sharedTerms: sharedTermList,
      nameMatch: sharedNameTokens > 0,
      _sort: score + nameBonus,
    })
  }

  scored.sort((left, right) => right._sort - left._sort
    || (right.downloads ?? -1) - (left.downloads ?? -1)
    || (right.stars ?? -1) - (left.stars ?? -1)
    || left.packageName.localeCompare(right.packageName))

  const deduped = []
  const seenPackages = new Set()
  for (const candidate of scored) {
    const key = candidate.packageName.toLowerCase()
    if (seenPackages.has(key)) continue
    seenPackages.add(key)
    const { _sort, ...clean } = candidate
    deduped.push(clean)
    if (deduped.length >= limit) break
  }
  return deduped
}

export function normalizeCatalog(raw) {
  const plugins = Array.isArray(raw?.plugins) ? raw.plugins : []
  const entries = []
  for (let index = 0; index < plugins.length; index += 1) {
    const plugin = plugins[index]
    if (!isRecord(plugin)) continue
    const npm = typeof plugin.npm === 'string' ? plugin.npm.trim() : null
    if (!isValidPackageName(npm)) continue
    const description = isRecord(plugin.description) ? plugin.description : {}
    const categories = (Array.isArray(plugin.category) ? plugin.category : [plugin.category])
      .filter(value => typeof value === 'string' && value.length > 0)
    const keywords = Array.isArray(plugin.keywords)
      ? plugin.keywords.filter(value => typeof value === 'string').slice(0, 30)
      : []
    const numberOrNull = value => typeof value === 'number' && Number.isFinite(value) ? value : null
    const httpUrl = value => {
      if (typeof value !== 'string') return null
      try {
        const url = new URL(value)
        return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null
      } catch {
        return null
      }
    }
    entries.push({
      key: typeof plugin.name === 'string' ? plugin.name : `${npm}#${index}`,
      name: typeof plugin.name === 'string' ? plugin.name.slice(0, 300) : npm,
      npm,
      version: typeof plugin.version === 'string' ? plugin.version.slice(0, 80) : null,
      title: typeof plugin.displayName === 'string' ? plugin.displayName.slice(0, 160) : null,
      descriptionZh: typeof description.zh === 'string' ? description.zh.slice(0, 1400) : '',
      descriptionEn: typeof description.en === 'string' ? description.en.slice(0, 1400) : '',
      category: categories.slice(0, 8),
      keywords,
      repoUrl: httpUrl(plugin.url),
      pageUrl: httpUrl(plugin.page),
      stars: numberOrNull(plugin.stars),
      downloads: numberOrNull(plugin.downloads),
    })
  }
  return {
    entries,
    updatedAt: typeof raw?.updated === 'string' ? raw.updated : null,
    catalogName: typeof raw?.name === 'string' ? raw.name : null,
  }
}
