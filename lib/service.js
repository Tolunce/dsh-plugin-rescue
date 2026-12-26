/**
 * Host-side Plugin Rescue service.
 *
 * - Installed compatibility and same-name update checks come from DSH's own
 *   pluginManager service, so they follow the running client's rules.
 * - Replacement matching uses the public community catalog, then checks the
 *   live registry manifest of each proposed package against the running DSH.
 * - Downloads go into an isolated directory; this service never mutates the
 *   profile, disables plugins, or installs packages.
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {
  RescueError,
  blockedUpdateReason,
  buildCatalogIndex,
  chooseBestListedVersion,
  evaluateCandidateCompatibility,
  isExactVersion,
  isNewerVersion,
  isRecord,
  isValidPackageName,
  normalizeCatalog,
  rankAlternatives,
  requirementText,
  selectCompatibleVersion,
} from './core.js'
import { ArchiveError, extractPackageTarball, readFileFromPackageTarball } from './tar.js'

const OWN = Object.prototype.hasOwnProperty
const PLUGIN_VERSION = '1.0.0'
const DEFAULT_CATALOG_URL = 'https://awesome-dsh-plugin.com/plugins.json'
const OFFICIAL_REGISTRY = 'https://registry.npmjs.org/'
const CATALOG_TTL_MS = 6 * 60 * 60 * 1000
const PACKUMENT_TTL_MS = 5 * 60 * 1000
const REGISTRY_TTL_MS = 10 * 60 * 1000
const DEFAULT_MAX_DOWNLOAD_BYTES = 128 * 1024 * 1024
const DEFAULT_MAX_UNPACKED_BYTES = 512 * 1024 * 1024
const DEFAULT_DOWNLOAD_TIMEOUT_MS = 120_000
const DEFAULT_CATALOG_TIMEOUT_MS = 8_000
const DEFAULT_REGISTRY_TIMEOUT_MS = 25_000

export function defaultDownloadRoot() {
  return path.join(os.homedir(), 'Downloads', 'DSH-Plugin-Rescue')
}

export function detectRuntimeVersionFromEnv() {
  const install = process.env.DSH_INSTALL_DIR
  if (typeof install !== 'string' || install === '') return null
  try {
    const manifest = JSON.parse(readFileSync(path.join(install, 'package.json'), 'utf8'))
    if (manifest?.name === '@deepseek-ai/dsh' && isExactVersion(manifest.version)) return manifest.version
  } catch {
    // The service falls back to the installation-provided base bundle version.
  }
  return null
}

function timestamp() {
  return new Date().toISOString()
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}

function short(value, max = 700) {
  if (typeof value !== 'string') return ''
  return value.length > max ? `${value.slice(0, max - 1)}…` : value
}

function stableNow(now) {
  try {
    const value = now()
    return value instanceof Date ? value.toISOString() : new Date(value).toISOString()
  } catch {
    return timestamp()
  }
}

function localizedText(value) {
  if (typeof value === 'string') return value
  if (!isRecord(value)) return ''
  for (const key of ['zh-CN', 'zh', 'en', 'en-US']) {
    if (typeof value[key] === 'string' && value[key] !== '') return value[key]
  }
  for (const item of Object.values(value)) if (typeof item === 'string' && item !== '') return item
  return ''
}

function normalizeBundle(bundle, runtimePlugins) {
  const rows = Array.isArray(bundle.rows) ? bundle.rows : []
  const rowEntries = rows.map(row => {
    if (typeof row.entryId === 'string') {
      const exact = runtimePlugins.find(plugin => plugin.entryId === row.entryId)
      if (exact) return exact
    }
    const byModule = runtimePlugins.find(plugin => plugin.moduleName === row.moduleName)
    return byModule ?? null
  }).filter(Boolean)
  const failedRows = rowEntries.filter(plugin => plugin.fiberPhase === 'failed'
    || (typeof plugin.diagnostic === 'string' && plugin.diagnostic.trim() !== ''))
  let compatibility
  if (bundle.error?.code === 'incompatible-version') {
    const first = Array.isArray(bundle.error.incompatible) ? bundle.error.incompatible[0] : null
    compatibility = {
      code: 'incompatible',
      diagnostic: short(bundle.error.diagnostic ?? ''),
      requirements: isRecord(first?.requirements) ? first.requirements : {},
    }
  } else if (bundle.error) {
    compatibility = {
      code: 'error',
      diagnostic: short(bundle.error.diagnostic ?? bundle.error.code ?? 'unknown'),
      requirements: {},
    }
  } else if (failedRows.length > 0) {
    compatibility = {
      code: 'load-error',
      diagnostic: short(failedRows.map(plugin => plugin.diagnostic).filter(Boolean).join('；') || '插件加载失败'),
      requirements: {},
    }
  } else {
    compatibility = { code: bundle.enabled ? 'compatible' : 'disabled', diagnostic: '', requirements: {} }
  }
  return {
    name: bundle.name,
    title: short(localizedText(bundle.meta?.title) || bundle.description || bundle.name, 180),
    description: short(localizedText(bundle.meta?.description) || bundle.description || '', 900),
    version: bundle.version ?? '0.0.0',
    enabled: bundle.enabled === true,
    installed: bundle.installed === true,
    removable: bundle.removable === true,
    source: typeof bundle.source === 'string' ? bundle.source : '',
    sourceKind: sourceKindOf(bundle),
    compatibility,
    runtimeRows: rowEntries.map(plugin => ({
      entryId: plugin.entryId,
      enabled: plugin.enabled === true,
      fiberPhase: plugin.fiberPhase ?? null,
      ...(plugin.diagnostic ? { diagnostic: short(plugin.diagnostic, 300) } : {}),
    })),
  }
}

function sourceKindOf(bundle) {
  const source = typeof bundle.source === 'string' ? bundle.source : ''
  if (/^(file|link):/i.test(source)
    || /^[A-Za-z]:[\\/]/.test(source)
    || source.startsWith('/')
    || source.startsWith('./')
    || source.startsWith('.\\')) return 'local'
  if (bundle.update === 'git'
    || /^(git\+|github:|gitlab:|bitbucket:|git@)/i.test(source)
    || /\.git(?:#|$)/i.test(source)) return 'git'
  return 'registry'
}

function slimVersion(version) {
  if (!isRecord(version)) return null
  const result = {
    version: typeof version.version === 'string' ? version.version : null,
    ...(typeof version.publishedAt === 'string' ? { publishedAt: version.publishedAt } : {}),
    tags: Array.isArray(version.tags) ? version.tags.filter(tag => typeof tag === 'string') : [],
    prerelease: version.prerelease === true,
    bundle: version.bundle === true,
  }
  if (typeof version.deprecated === 'string' && version.deprecated !== '') result.deprecated = short(version.deprecated, 300)
  if (isRecord(version.incompatible)) {
    result.incompatible = {
      ...(typeof version.incompatible.version === 'string' ? { version: version.incompatible.version } : {}),
      ...(typeof version.incompatible.runtimeVersion === 'string' ? { runtimeVersion: version.incompatible.runtimeVersion } : {}),
      requirements: isRecord(version.incompatible.requirements) ? version.incompatible.requirements : {},
    }
  }
  return result
}

function setStatus(item) {
  const code = item.compatibility.code
  if ((code === 'incompatible' || code === 'error' || code === 'load-error') && item.directUpdate?.best) {
    item.status = 'repair'
  } else if (code === 'incompatible' || code === 'error' || code === 'load-error') {
    item.status = 'replace'
  } else if (code === 'disabled' || !item.enabled) {
    item.status = 'disabled'
  } else if (item.directUpdate?.best) {
    item.status = 'update'
  } else {
    item.status = 'ok'
  }
}

const STATUS_ORDER = { repair: 0, replace: 1, update: 2, disabled: 3, ok: 4 }

function summarize(items) {
  return {
    total: items.length,
    compatible: items.filter(item => item.compatibility.code === 'compatible').length,
    incompatible: items.filter(item => item.compatibility.code === 'incompatible').length,
    errors: items.filter(item => item.compatibility.code === 'error' || item.compatibility.code === 'load-error').length,
    broken: items.filter(item => item.status === 'repair' || item.status === 'replace').length,
    updatesAvailable: items.filter(item => item.enabled && item.directUpdate?.best).length,
    replacementsReady: items.filter(item => Array.isArray(item.alternatives) && item.alternatives.length > 0).length,
    needsAttention: items.filter(item => item.status !== 'ok' && item.status !== 'disabled').length,
    disabled: items.filter(item => !item.enabled && item.compatibility.code === 'disabled').length,
  }
}

function isLoopbackHost(hostname) {
  return hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '[::1]' || hostname === '::1'
}

function assertTarballUrl(value) {
  let url
  try {
    url = new URL(value)
  } catch {
    throw new RescueError('安装包的下载地址无效', { code: 'invalid-tarball-url', status: 422 })
  }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopbackHost(url.hostname))) {
    throw new RescueError('安装包下载地址必须使用 HTTPS', { code: 'unsafe-tarball-url', status: 422 })
  }
  return url
}

export function verifyDistributionIntegrity(buffer, integrity, shasum) {
  const strength = { sha512: 4, sha384: 3, sha256: 2, sha1: 1 }
  const listed = String(integrity ?? '').trim().split(/\s+/).filter(Boolean).map((part) => {
    const dash = part.indexOf('-')
    if (dash <= 0) return null
    return { algorithm: part.slice(0, dash).toLowerCase(), value: part.slice(dash + 1).split('?')[0] }
  }).filter(Boolean).filter(part => OWN.call(strength, part.algorithm))
  listed.sort((left, right) => strength[right.algorithm] - strength[left.algorithm])
  if (listed.length > 0) {
    const expected = listed[0]
    const actual = createHash(expected.algorithm).update(buffer).digest('base64')
    if (actual !== expected.value) {
      throw new RescueError(`安装包校验失败（${expected.algorithm.toUpperCase()} 摘要不一致），未保存`, {
        code: 'integrity-mismatch',
        status: 422,
      })
    }
    return { algorithm: expected.algorithm, expected: `${expected.algorithm}-${expected.value}`, verified: true }
  }
  if (typeof shasum === 'string' && /^[a-f0-9]{40}$/i.test(shasum)) {
    const actual = createHash('sha1').update(buffer).digest('hex')
    if (actual !== shasum.toLowerCase()) {
      throw new RescueError('安装包校验失败（SHA-1 摘要不一致），未保存', { code: 'integrity-mismatch', status: 422 })
    }
    return { algorithm: 'sha1', expected: `sha1-${shasum.toLowerCase()}`, verified: true }
  }
  throw new RescueError('发布包缺少完整性摘要，出于安全考虑未保存', {
    code: 'missing-integrity',
    status: 422,
  })
}

function safeDirectoryName(packageName) {
  return packageName.replace(/^@/, '').replace(/\//g, '__')
}

async function mapPool(values, concurrency, mapper) {
  const result = new Array(values.length)
  let next = 0
  const workers = Math.max(1, Math.min(concurrency, values.length))
  const run = async () => {
    while (true) {
      const index = next
      next += 1
      if (index >= values.length) return
      result[index] = await mapper(values[index], index)
    }
  }
  await Promise.all(Array.from({ length: workers }, run))
  return result
}

function cleanCandidate(candidate) {
  const { _concepts: _a, _terms: _b, _sort: _c, ...clean } = candidate
  return clean
}

export class RescueService {
  constructor(options = {}) {
    if (!options.pluginManager) throw new Error('RescueService requires pluginManager')
    this.pluginManager = options.pluginManager
    this.fetch = options.fetchImpl ?? globalThis.fetch
    if (typeof this.fetch !== 'function') throw new Error('RescueService requires fetch')
    this.now = options.now ?? (() => new Date())
    this.options = options.options ?? {}
    this.downloadRoot = path.resolve(
      options.downloadRoot
      ?? this.options.downloadDir
      ?? process.env.DSH_PLUGIN_RESCUE_DIR
      ?? defaultDownloadRoot(),
    )
    this.cacheDir = path.join(this.downloadRoot, '.cache')
    this.tempRoot = path.join(this.downloadRoot, '.tmp')
    this.catalogCacheFile = path.join(this.cacheDir, 'catalog.json')
    this.lastScanFile = path.join(this.cacheDir, 'last-scan.json')
    this.historyFile = path.join(this.downloadRoot, 'downloads.json')
    this.runtimeVersion = options.runtimeVersion ?? null
    this.runtimeVersionProvider = options.runtimeVersionProvider ?? null
    this.profileDir = options.profileDir
      ?? process.env.DSH_PROFILE_DIR
      ?? path.join(os.homedir(), '.dsh', 'profiles', process.env.DSH_PROFILE || 'desktop')
    this.versionListConcurrency = Number(options.versionListConcurrency ?? 4)
    this.alternativeConcurrency = Number(options.alternativeConcurrency ?? 2)
    this.catalogTimeoutMs = Number(options.catalogTimeoutMs ?? DEFAULT_CATALOG_TIMEOUT_MS)
    this.registryTimeoutMs = Number(options.registryTimeoutMs ?? DEFAULT_REGISTRY_TIMEOUT_MS)
    this.downloadTimeoutMs = Number(options.downloadTimeoutMs ?? DEFAULT_DOWNLOAD_TIMEOUT_MS)
    this.maxDownloadBytes = Number(options.maxDownloadBytes ?? this.options.maxDownloadBytes ?? DEFAULT_MAX_DOWNLOAD_BYTES)
    this.maxUnpackedBytes = Number(options.maxUnpackedBytes ?? this.options.maxUnpackedBytes ?? DEFAULT_MAX_UNPACKED_BYTES)
    this._catalogIndex = null
    this._catalogMeta = null
    this._catalogPending = null
    this._lastReport = null
    this._history = []
    this._scanningPromise = null
    this._scanning = false
    this._progress = null
    this._scanError = null
    this._packumentCache = new Map()
    this._packumentPending = new Map()
    this._registryCache = null
    this._disposed = false
    this._lifecycle = new AbortController()
    this._ready = this._initialize()
  }

  async _initialize() {
    await mkdir(this.cacheDir, { recursive: true })
    await mkdir(this.tempRoot, { recursive: true })
    try {
      const cached = JSON.parse(await readFile(this.catalogCacheFile, 'utf8'))
      if (Array.isArray(cached?.entries) && cached.entries.length > 0) {
        this._catalogMeta = {
          fetchedAt: cached.fetchedAt ?? null,
          source: cached.source ?? null,
          updatedAt: cached.updatedAt ?? null,
          entryCount: cached.entryCount ?? cached.entries.length,
        }
        this._catalogIndex = buildCatalogIndex(cached.entries)
      }
    } catch {
      // No catalog cache yet.
    }
    try {
      const previous = JSON.parse(await readFile(this.lastScanFile, 'utf8'))
      if (isRecord(previous) && Array.isArray(previous.items)) this._lastReport = previous
    } catch {
      // No previous scan yet.
    }
    try {
      const history = JSON.parse(await readFile(this.historyFile, 'utf8'))
      if (Array.isArray(history)) this._history = history.filter(isRecord).slice(0, 50)
    } catch {
      // No downloads yet.
    }
  }

  dispose() {
    this._disposed = true
    this._lifecycle.abort()
  }

  async _atomicWriteJson(file, value) {
    await mkdir(path.dirname(file), { recursive: true })
    const temp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`
    await writeFile(temp, JSON.stringify(value), 'utf8')
    await rename(temp, file)
  }

  async _resolveRuntimeVersion(bundles = []) {
    if (this.runtimeVersion) return this.runtimeVersion
    if (typeof this.runtimeVersionProvider === 'function') {
      try {
        const value = await this.runtimeVersionProvider()
        if (isExactVersion(value)) return value
      } catch {
        // Fall through to environment/profile information.
      }
    }
    const fromEnv = detectRuntimeVersionFromEnv()
    if (fromEnv) return fromEnv
    // The Host process does not necessarily inherit the shell environment
    // (DSH_INSTALL_DIR); ask the manager for its own installation inventory.
    let inventory = Array.isArray(bundles) ? bundles : []
    if (inventory.length === 0 && typeof this.pluginManager.listBundles === 'function') {
      try {
        inventory = await this.pluginManager.listBundles()
      } catch {
        inventory = []
      }
    }
    const base = (Array.isArray(inventory) ? inventory : [])
      .find(bundle => bundle?.name === '@deepseek-ai/dsh-base' && bundle.installed === false)
    if (typeof base?.version === 'string' && isExactVersion(base.version)) return base.version
    return null
  }

  async snapshot() {
    await this._ready
    const runtimeVersion = this.runtimeVersion ?? await this._resolveRuntimeVersion()
    if (runtimeVersion) this.runtimeVersion = runtimeVersion
    return {
      runtimeVersion: runtimeVersion ?? null,
      scanning: this._scanning,
      progress: this._progress,
      report: this._lastReport,
      scanError: this._scanError,
      downloads: this._history.map(record => this._decorateDownload(record)),
      storage: { downloadRoot: this.downloadRoot, historyFile: this.historyFile },
      pluginVersion: PLUGIN_VERSION,
    }
  }

  _decorateDownload(record) {
    return {
      ...record,
      exists: typeof record.packageDir === 'string' && existsSync(record.packageDir)
        && typeof record.tarballPath === 'string' && existsSync(record.tarballPath),
    }
  }

  _assertUsable() {
    if (this._disposed) throw new RescueError('插件救援已停止', { code: 'disposed', status: 503 })
  }

  startScan(options = {}) {
    if (this._scanningPromise) return Promise.resolve({ started: false })
    this._assertUsable()
    this._scanning = true
    this._scanError = null
    this._progress = { phase: 'installed', done: 0, total: 0 }
    this._scanningPromise = this._runScan(options.force === true)
      .catch(error => {
        this._scanError = { message: short(errorMessage(error), 700), at: timestamp() }
        return null
      })
      .finally(() => {
        this._scanning = false
        this._scanningPromise = null
      })
    return Promise.resolve({ started: true })
  }

  async scan(options = {}) {
    await this.startScan(options)
    if (this._scanningPromise) await this._scanningPromise
    if (this._scanError) throw new RescueError(this._scanError.message, { code: 'scan-failed', status: 502 })
    return this._lastReport
  }

  async _runScan(force) {
    await this._ready
    const bundles = await this.pluginManager.listBundles()
    let runtimePlugins = []
    try {
      runtimePlugins = await this.pluginManager.listPlugins()
    } catch {
      runtimePlugins = []
    }
    const runtimeVersion = await this._resolveRuntimeVersion(Array.isArray(bundles) ? bundles : [])
    if (!runtimeVersion) throw new RescueError('无法读取当前 DSH 版本，已停止兼容性检查', { code: 'runtime-version', status: 503 })
    this.runtimeVersion = runtimeVersion
    const installed = (Array.isArray(bundles) ? bundles : [])
      .filter(bundle => bundle && bundle.availability === 'profile' && bundle.installed === true)
      .map(bundle => normalizeBundle(bundle, Array.isArray(runtimePlugins) ? runtimePlugins : []))
    // listBundles() cannot always read display metadata for a refused bundle
    // (its own runtime metadata is unavailable). The installed package.json is
    // still on disk and its public description/keywords are our best matching
    // signal for exactly those broken plugins, so fill them from there.
    await mapPool(installed, 6, async (entry) => {
      if (!this.profileDir || !isValidPackageName(entry.name)) return
      try {
        const manifestPath = path.join(this.profileDir, 'node_modules', entry.name, 'package.json')
        const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
        if (isRecord(manifest)) {
          if (!entry.description && typeof manifest.description === 'string') entry.description = short(manifest.description, 900)
          if (Array.isArray(manifest.keywords)) entry.keywords = manifest.keywords.filter(value => typeof value === 'string').slice(0, 30)
          entry.repoUrl = isRecord(manifest.repository) && typeof manifest.repository.url === 'string'
            ? manifest.repository.url
            : (typeof manifest.repository === 'string' ? manifest.repository : null)
        }
      } catch {
        // Missing or malformed installed manifests simply leave the catalog
        // description as the only matching signal.
      }
    })
    this._progress = { phase: 'updates', done: 0, total: installed.length }

    // Start the catalog request now so it overlaps DSH's per-package version checks.
    const catalogPromise = this.getCatalog(force).then(
      catalog => ({ ok: true, catalog }),
      error => ({ ok: false, error }),
    )

    await mapPool(installed, this.versionListConcurrency, async (entry) => {
      entry.directUpdate = await this._checkDirectUpdate(entry)
      setStatus(entry)
      if (this._progress?.phase === 'updates') this._progress.done += 1
    })

    const catalogOutcome = await catalogPromise
    let catalog
    if (catalogOutcome.ok) {
      catalog = catalogOutcome.catalog
    } else {
      catalog = {
        entries: [],
        status: 'unavailable',
        stale: false,
        fetchedAt: null,
        source: null,
        updatedAt: null,
        entryCount: 0,
        error: short(errorMessage(catalogOutcome.error), 500),
      }
    }

    const installedNames = new Set(installed.map(entry => entry.name.toLowerCase()))
    const needsAlternatives = installed.filter(entry =>
      entry.compatibility.code === 'incompatible'
      || entry.compatibility.code === 'error'
      || entry.compatibility.code === 'load-error')
    this._progress = { phase: 'alternatives', done: 0, total: needsAlternatives.length }
    await mapPool(needsAlternatives, this.alternativeConcurrency, async (entry) => {
      const result = await this._computeAlternatives(entry, runtimeVersion, installedNames, catalog, 3)
      entry.alternatives = result.alternatives
      entry.alternativesState = result.state
      if (this._progress?.phase === 'alternatives') this._progress.done += 1
    })
    for (const entry of installed) {
      if (entry.alternatives === undefined) {
        entry.alternatives = []
        entry.alternativesState = { status: 'not-searched', verifiedCount: 0 }
      }
    }

    installed.sort((left, right) => (STATUS_ORDER[left.status] ?? 9) - (STATUS_ORDER[right.status] ?? 9)
      || left.name.localeCompare(right.name))
    const checkedAt = stableNow(this.now)
    const report = {
      schema: 'dsh-plugin-rescue/report/v1',
      checkedAt,
      runtimeVersion,
      catalog: {
        status: catalog.status,
        stale: catalog.stale === true,
        fetchedAt: catalog.fetchedAt ?? null,
        source: catalog.source ?? null,
        updatedAt: catalog.updatedAt ?? null,
        entryCount: catalog.entryCount ?? catalog.entries.length,
        ...(catalog.error ? { error: catalog.error } : {}),
      },
      summary: summarize(installed),
      items: installed,
    }
    this._lastReport = report
    try {
      await this._atomicWriteJson(this.lastScanFile, report)
    } catch {
      // A read-only cache must not fail a completed scan.
    }
    this._progress = { phase: 'done', done: installed.length, total: installed.length }
    return report
  }

  async _checkDirectUpdate(entry) {
    if (entry.sourceKind === 'local') {
      return { status: 'local', best: null, latest: null, reason: '本地目录插件不参与注册表版本检查' }
    }
    if (entry.sourceKind === 'git') {
      return { status: 'git', best: null, latest: null, reason: 'Git 安装的插件不由注册表版本检查覆盖' }
    }
    let listing
    try {
      listing = await this.pluginManager.listVersions(entry.name)
    } catch (error) {
      return { status: 'error', best: null, latest: null, reason: short(errorMessage(error), 500) }
    }
    if (!isRecord(listing)) return { status: 'error', best: null, latest: null, reason: '版本检查没有返回结果' }
    if (listing.status === 'refused') {
      return {
        status: 'error',
        best: null,
        latest: null,
        problem: typeof listing.problem === 'string' ? listing.problem : 'unknown',
        reason: short(listing.reason ?? '版本检查未完成', 500),
      }
    }
    const versions = Array.isArray(listing.versions) ? listing.versions.filter(isRecord) : []
    const best = chooseBestListedVersion(versions)
    const latest = versions[0] ?? null
    const base = {
      best: slimVersion(best),
      latest: slimVersion(latest),
      registry: listing.registry ?? null,
      omitted: Number.isFinite(listing.omitted) ? listing.omitted : 0,
      versions: versions.slice(0, 5).map(slimVersion),
    }
    if (versions.length === 0) return { status: 'current', ...base }
    if (best) return { status: 'available', ...base }
    return { status: 'blocked', ...base, blockedReason: blockedUpdateReason(latest) }
  }

  _catalogMetadata(catalog) {
    return {
      entries: catalog.entries,
      status: 'ok',
      stale: catalog.stale === true,
      fetchedAt: catalog.fetchedAt ?? null,
      source: catalog.source ?? null,
      updatedAt: catalog.updatedAt ?? null,
      entryCount: catalog.entryCount ?? catalog.entries.length,
      ...(catalog.error ? { error: catalog.error } : {}),
    }
  }

  _freshCatalog() {
    if (!this._catalogIndex || !this._catalogMeta?.fetchedAt) return null
    const age = Date.parse(this._catalogMeta.fetchedAt)
    if (!Number.isFinite(age) || this.now().getTime() - age >= CATALOG_TTL_MS) return null
    return { ...this._catalogMeta, entries: this._catalogIndex, status: 'ok', stale: false }
  }

  async getCatalog(force = false) {
    await this._ready
    if (!force) {
      const fresh = this._freshCatalog()
      if (fresh) return fresh
    }
    if (this._catalogPending) return this._catalogPending
    this._catalogPending = this._fetchCatalog()
      .then(catalog => {
        this._catalogMeta = {
          fetchedAt: catalog.fetchedAt,
          source: catalog.source,
          updatedAt: catalog.updatedAt,
          entryCount: catalog.entryCount,
        }
        this._catalogIndex = buildCatalogIndex(catalog.entries)
        return { ...catalog, entries: this._catalogIndex }
      })
      .catch(error => {
        if (this._catalogIndex && this._catalogMeta) {
          // Stale public metadata is clearly marked as stale in every response.
          return {
            ...this._catalogMeta,
            entries: this._catalogIndex,
            status: 'ok',
            stale: true,
            error: short(errorMessage(error), 400),
          }
        }
        throw error instanceof RescueError
          ? error
          : new RescueError(`无法获取社区插件目录：${errorMessage(error)}`, { code: 'catalog-unavailable', status: 502 })
      })
      .finally(() => {
        this._catalogPending = null
      })
    return this._catalogPending
  }

  async _fetchCatalog() {
    const errors = []
    const configured = this.options.catalogUrl
      ? (Array.isArray(this.options.catalogUrl) ? this.options.catalogUrl : [this.options.catalogUrl])
      : [DEFAULT_CATALOG_URL]
    for (const source of configured) {
      try {
        const res = await this.fetch(String(source), {
          headers: { accept: 'application/json', 'user-agent': `dsh-plugin-rescue/${PLUGIN_VERSION}` },
          signal: AbortSignal.any([AbortSignal.timeout(this.catalogTimeoutMs), this._lifecycle.signal]),
          redirect: 'follow',
        })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const buffer = await this._readResponseBuffer(res, 64 * 1024 * 1024)
        const raw = JSON.parse(buffer.toString('utf8'))
        const normalized = normalizeCatalog(raw)
        if (normalized.entries.length === 0) throw new Error('目录里没有可下载的 npm 插件条目')
        const fetchedAt = stableNow(this.now)
        const data = {
          version: 1,
          fetchedAt,
          source: String(source),
          updatedAt: normalized.updatedAt,
          entryCount: normalized.entries.length,
          entries: normalized.entries,
        }
        try {
          await this._atomicWriteJson(this.catalogCacheFile, data)
        } catch {
          // Catalog still works in memory if the cache directory is read-only.
        }
        return { ...this._catalogMetadata(data), stale: false }
      } catch (error) {
        errors.push(`目录 ${source}: ${short(errorMessage(error), 200)}`)
      }
    }
    // npm package carrying the same catalog is an independent fallback host.
    try {
      const registries = await this._registries()
      for (const base of registries) {
        try {
          const res = await this.fetch(`${base}dsh-plugin-catalog/latest`, {
            headers: { accept: 'application/json', 'user-agent': `dsh-plugin-rescue/${PLUGIN_VERSION}` },
            signal: AbortSignal.any([AbortSignal.timeout(this.catalogTimeoutMs), this._lifecycle.signal]),
            redirect: 'follow',
          })
          if (!res.ok) throw new Error(`HTTP ${res.status}`)
          const meta = await res.json()
          const tarball = meta?.dist?.tarball
          if (typeof tarball !== 'string') throw new Error('目录包没有 tarball 地址')
          const tarUrl = assertTarballUrl(tarball)
          const tarRes = await this.fetch(tarUrl.toString(), {
            signal: AbortSignal.any([AbortSignal.timeout(this.catalogTimeoutMs), this._lifecycle.signal]),
            redirect: 'follow',
          })
          if (!tarRes.ok) throw new Error(`HTTP ${tarRes.status}`)
          const tarBuffer = await this._readResponseBuffer(tarRes, 64 * 1024 * 1024)
          const file = readFileFromPackageTarball(tarBuffer, 'package/plugins.json', { maxUnpackedBytes: 512 * 1024 * 1024 })
          if (!file) throw new Error('目录包缺少 package/plugins.json')
          const normalized = normalizeCatalog(JSON.parse(file.toString('utf8')))
          if (normalized.entries.length === 0) throw new Error('目录包没有可用条目')
          const data = {
            version: 1,
            fetchedAt: stableNow(this.now),
            source: `npm:dsh-plugin-catalog@${meta.version ?? 'latest'}`,
            updatedAt: normalized.updatedAt,
            entryCount: normalized.entries.length,
            entries: normalized.entries,
          }
          try {
            await this._atomicWriteJson(this.catalogCacheFile, data)
          } catch {
            // Cache failure does not invalidate a live catalog response.
          }
          return { ...this._catalogMetadata(data), stale: false }
        } catch (error) {
          errors.push(`npm 目录包 ${base}: ${short(errorMessage(error), 200)}`)
        }
      }
    } catch (error) {
      errors.push(errorMessage(error))
    }
    throw new RescueError(`无法获取社区插件目录（${errors.slice(0, 3).join('；')}）`, {
      code: 'catalog-unavailable',
      status: 502,
    })
  }

  async _readResponseBuffer(res, maxBytes) {
    const lengthHeader = res.headers?.get?.('content-length')
    if (lengthHeader !== null && lengthHeader !== undefined && Number(lengthHeader) > maxBytes) {
      throw new RescueError('响应内容超过允许的大小', { code: 'too-large', status: 413 })
    }
    if (!res.body) {
      const buffer = Buffer.from(await res.arrayBuffer())
      if (buffer.length > maxBytes) throw new RescueError('响应内容超过允许的大小', { code: 'too-large', status: 413 })
      return buffer
    }
    const reader = res.body.getReader()
    const chunks = []
    let total = 0
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        total += value.byteLength
        if (total > maxBytes) {
          await reader.cancel().catch(() => {})
          throw new RescueError('下载内容超过允许的大小', { code: 'too-large', status: 413 })
        }
        chunks.push(Buffer.from(value))
      }
    } finally {
      reader.releaseLock?.()
    }
    return Buffer.concat(chunks, total)
  }

  async _registries() {
    if (this._registryCache && this.now().getTime() - this._registryCache.at < REGISTRY_TTL_MS) {
      return this._registryCache.values
    }
    const candidates = []
    if (Array.isArray(this.options.registries)) candidates.push(...this.options.registries)
    try {
      const registries = await this.pluginManager.registries()
      if (isRecord(registries)) {
        if (typeof registries.registry === 'string') candidates.push(registries.registry)
        if (typeof registries.resolved === 'string') candidates.push(registries.resolved)
        if (Array.isArray(registries.fallbackRegistries)) candidates.push(...registries.fallbackRegistries)
      }
    } catch {
      // Defaults below keep a usable registry plan.
    }
    candidates.push(OFFICIAL_REGISTRY)
    const values = []
    const seen = new Set()
    for (const raw of candidates) {
      if (typeof raw !== 'string' || raw.trim() === '') continue
      try {
        const url = new URL(raw)
        if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopbackHost(url.hostname))) continue
        const normalized = `${url.origin}${url.pathname.replace(/\/+$/u, '')}/`
        if (seen.has(normalized)) continue
        seen.add(normalized)
        values.push(normalized)
      } catch {
        // Ignore a malformed registry entry rather than aborting the fallback plan.
      }
    }
    this._registryCache = { at: this.now().getTime(), values }
    return values
  }

  async _fetchPackument(packageName) {
    if (!isValidPackageName(packageName)) {
      throw new RescueError(`无效的 npm 包名：${packageName}`, { code: 'invalid-package', status: 400 })
    }
    const key = packageName.toLowerCase()
    const cached = this._packumentCache.get(key)
    const nowMs = this.now().getTime()
    if (cached && nowMs - cached.at < PACKUMENT_TTL_MS) return cached.data
    if (this._packumentPending.has(key)) return this._packumentPending.get(key)
    const pending = this._loadPackument(packageName, key)
      .then(data => {
        this._packumentCache.set(key, { at: nowMs, data })
        return data
      })
      .finally(() => {
        this._packumentPending.delete(key)
      })
    this._packumentPending.set(key, pending)
    return pending
  }

  async _loadPackument(packageName, key) {
    const errors = []
    const registries = await this._registries()
    for (const base of registries) {
      try {
        const res = await this.fetch(`${base}${encodeURIComponent(packageName)}`, {
          headers: {
            accept: 'application/json',
            'user-agent': `dsh-plugin-rescue/${PLUGIN_VERSION}`,
          },
          signal: AbortSignal.any([AbortSignal.timeout(this.registryTimeoutMs), this._lifecycle.signal]),
          redirect: 'follow',
        })
        if (res.status === 404) {
          errors.push(`${base}: 未找到（404）`)
          continue
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const buffer = await this._readResponseBuffer(res, 32 * 1024 * 1024)
        const doc = JSON.parse(buffer.toString('utf8'))
        if (!isRecord(doc) || !isRecord(doc.versions)) throw new Error('返回内容不是 npm 版本清单')
        return { doc, registry: base }
      } catch (error) {
        if (error instanceof RescueError && error.code === 'too-large') throw error
        errors.push(`${base}: ${short(errorMessage(error), 160)}`)
      }
    }
    throw new RescueError(`无法读取 ${packageName} 的版本信息（${errors.slice(0, 3).join('；')}）`, {
      code: 'registry-unavailable',
      status: 502,
    })
  }

  async _verifyAlternative(candidate, runtimeVersion) {
    try {
      const { doc, registry } = await this._fetchPackument(candidate.packageName)
      const selected = selectCompatibleVersion(doc, runtimeVersion)
      if (!selected.version) {
        return { ok: false, reason: selected.reason, candidate: cleanCandidate(candidate) }
      }
      return {
        ok: true,
        candidate: {
          ...cleanCandidate(candidate),
          version: selected.version,
          latestVersion: selected.latestVersion,
          catalogVersion: candidate.catalogVersion,
          compatibility: selected.compatibility,
          prerelease: selected.prerelease,
          fellBackFromLatestTag: selected.fellBackFromLatestTag,
          verified: true,
          registry,
        },
      }
    } catch (error) {
      return { ok: false, reason: short(errorMessage(error), 300), candidate: cleanCandidate(candidate) }
    }
  }

  async _computeAlternatives(entry, runtimeVersion, installedNames, catalog, limit = 3) {
    if (catalog.status !== 'ok') {
      return {
        alternatives: [],
        state: { status: 'error', verifiedCount: 0, error: catalog.error ?? '社区目录不可用' },
      }
    }
    // The installed manifest is the primary signal. Many plugins describe
    // themselves in the catalog more completely (in both languages), so merge
    // exact-package catalog text for matching without showing it as replacement.
    const exactEntries = catalog.entries.filter(candidate =>
      typeof candidate.npm === 'string' && candidate.npm.toLowerCase() === entry.name.toLowerCase())
    const matchingProfile = {
      ...entry,
      description: [
        entry.description,
        ...exactEntries.flatMap(candidate => [candidate.descriptionZh, candidate.descriptionEn]),
      ].filter(Boolean).join('\n'),
      keywords: [...(entry.keywords ?? []), ...exactEntries.flatMap(candidate => candidate.keywords ?? [])],
    }
    const ranked = rankAlternatives(matchingProfile, catalog.entries, {
      installedNames,
      limit: Math.max(limit * 2, 6),
    })
    if (ranked.length === 0) {
      return {
        alternatives: [],
        state: {
          status: 'none',
          verifiedCount: 0,
          checkedCount: 0,
          catalogStale: catalog.stale === true,
        },
      }
    }
    const verdicts = await mapPool(ranked, Math.min(3, ranked.length), candidate =>
      this._verifyAlternative(candidate, runtimeVersion))
    const verified = verdicts.filter(verdict => verdict.ok).map(verdict => verdict.candidate).slice(0, limit)
    const rejectedReasons = [...new Set(verdicts.filter(verdict => !verdict.ok).map(verdict => verdict.reason).filter(Boolean))]
    return {
      alternatives: verified,
      state: {
        status: verified.length > 0 ? 'ready' : 'none',
        verifiedCount: verified.length,
        checkedCount: ranked.length,
        rejectedCount: verdicts.filter(verdict => !verdict.ok).length,
        catalogStale: catalog.stale === true,
        ...(verified.length === 0 && rejectedReasons.length > 0
          ? { note: short(rejectedReasons[0], 260) }
          : {}),
      },
    }
  }

  async findAlternatives(packageName, options = {}) {
    await this._ready
    if (!isValidPackageName(packageName)) {
      throw new RescueError('无效的插件包名', { code: 'invalid-package', status: 400 })
    }
    if (!this._lastReport || this._lastReport.runtimeVersion !== this.runtimeVersion) {
      await this.scan()
    }
    let report = this._lastReport
    let item = report.items.find(entry => entry.name === packageName)
    if (!item) throw new RescueError('没有在已安装插件中找到这个包', { code: 'not-installed', status: 404 })
    if (item.alternativesState?.status === 'ready' && Array.isArray(item.alternatives) && item.alternatives.length > 0) {
      return {
        packageName,
        alternatives: item.alternatives,
        state: item.alternativesState,
        catalog: report.catalog,
      }
    }
    const limit = Math.max(1, Math.min(Number(options.limit ?? 3), 5))
    let catalog
    try {
      catalog = await this.getCatalog(false)
    } catch (error) {
      const state = { status: 'error', verifiedCount: 0, error: short(errorMessage(error), 500) }
      item.alternatives = []
      item.alternativesState = state
      return { packageName, alternatives: [], state, catalog: report.catalog }
    }
    const installedNames = new Set(report.items.map(entry => entry.name.toLowerCase()))
    const result = await this._computeAlternatives(item, report.runtimeVersion, installedNames, catalog, limit)
    item.alternatives = result.alternatives
    item.alternativesState = result.state
    report.summary = summarize(report.items)
    report.catalog = {
      ...report.catalog,
      status: 'ok',
      stale: catalog.stale === true,
      fetchedAt: catalog.fetchedAt ?? null,
      source: catalog.source ?? null,
      updatedAt: catalog.updatedAt ?? null,
      entryCount: catalog.entryCount ?? catalog.entries.length,
      ...(catalog.error ? { error: catalog.error } : {}),
    }
    this._lastReport = report
    try {
      await this._atomicWriteJson(this.lastScanFile, report)
    } catch {
      // A read-only cache should not hide a completed in-memory match.
    }
    return { packageName, alternatives: result.alternatives, state: result.state, catalog: report.catalog }
  }

  async download(request = {}) {
    await this._ready
    const packageName = request.packageName
    const version = request.version
    if (!isValidPackageName(packageName)) {
      throw new RescueError('无效的插件包名', { code: 'invalid-package', status: 400 })
    }
    if (!isExactVersion(version)) {
      throw new RescueError('必须指定一个精确的版本号', { code: 'invalid-version', status: 400 })
    }
    const runtimeVersion = this.runtimeVersion ?? await this._resolveRuntimeVersion()
    if (!runtimeVersion) {
      throw new RescueError('当前 DSH 版本未知，无法验证兼容性，未下载', { code: 'runtime-version', status: 503 })
    }
    const { doc, registry } = await this._fetchPackument(packageName)
    const rawManifest = doc.versions?.[version]
    if (!isRecord(rawManifest)) {
      throw new RescueError(`${packageName} 没有 ${version} 这个版本`, { code: 'version-not-found', status: 404 })
    }
    const manifestName = typeof rawManifest.name === 'string' ? rawManifest.name : packageName
    if (manifestName !== packageName) {
      throw new RescueError(`注册表返回了另一个包名（${manifestName}），未下载`, { code: 'unexpected-package', status: 422 })
    }
    if (!(isRecord(rawManifest.dsh) && isRecord(rawManifest.dsh.bundle))) {
      throw new RescueError(`${packageName}@${version} 没有声明 dsh.bundle，不是可安装的 DSH 插件`, {
        code: 'not-bundle',
        status: 422,
      })
    }
    const compatibility = evaluateCandidateCompatibility(rawManifest, runtimeVersion)
    if (!compatibility.accepted) {
      throw new RescueError(`${packageName}@${version} 不适用于当前 DSH ${runtimeVersion}：${compatibility.reason ?? requirementText(compatibility)}`, {
        code: 'incompatible',
        status: 422,
      })
    }

    let installed = null
    try {
      const bundles = await this.pluginManager.listBundles()
      installed = (Array.isArray(bundles) ? bundles : [])
        .find(bundle => bundle?.availability === 'profile' && bundle.installed === true && bundle.name === packageName) ?? null
    } catch {
      installed = null
    }
    let kind = 'replacement'
    let fromVersion = null
    let requestedFor = typeof request.requestedFor === 'string' && isValidPackageName(request.requestedFor)
      ? request.requestedFor
      : null
    if (installed) {
      kind = 'update'
      fromVersion = installed.version ?? null
      if (!isNewerVersion(version, fromVersion)) {
        throw new RescueError(`${packageName}@${version} 并不比已安装的 ${fromVersion} 新；不会下载同版本或降级版本`, {
          code: 'not-newer',
          status: 409,
        })
      }
    } else if (requestedFor === null && isRecord(this._lastReport) && Array.isArray(this._lastReport.items)) {
      // The UI names the plugin being replaced. For agent calls that omit it,
      // recover the same context from the last scan's proposed alternatives.
      const parent = this._lastReport.items.find(item =>
        Array.isArray(item.alternatives) && item.alternatives.some(candidate => candidate.packageName === packageName))
      if (parent) requestedFor = parent.name
    }

    const dist = isRecord(rawManifest.dist) ? rawManifest.dist : {}
    if (typeof dist.tarball !== 'string') throw new RescueError('发布清单没有 tarball 地址', { code: 'missing-tarball', status: 422 })
    const tarUrl = assertTarballUrl(dist.tarball)
    const downloadSignal = AbortSignal.any([AbortSignal.timeout(this.downloadTimeoutMs), this._lifecycle.signal])
    let response
    try {
      response = await this.fetch(tarUrl.toString(), {
        headers: { 'user-agent': `dsh-plugin-rescue/${PLUGIN_VERSION}` },
        redirect: 'follow',
        signal: downloadSignal,
      })
    } catch (error) {
      if (this._lifecycle.signal.aborted) throw new RescueError('插件救援已停止，下载取消', { code: 'disposed', status: 503 })
      throw new RescueError(`下载 ${packageName}@${version} 失败：${short(errorMessage(error), 260)}`, {
        code: 'download-failed',
        status: 502,
      })
    }
    if (!response.ok) {
      throw new RescueError(`下载 ${packageName}@${version} 失败：HTTP ${response.status}`, { code: 'download-failed', status: 502 })
    }
    if (typeof response.url === 'string' && response.url !== '') assertTarballUrl(response.url)
    let tarball
    try {
      tarball = await this._readResponseBuffer(response, this.maxDownloadBytes)
    } catch (error) {
      if (error instanceof RescueError) throw error
      throw new RescueError(`下载不完整：${short(errorMessage(error), 260)}`, { code: 'download-failed', status: 502 })
    }
    const integrity = verifyDistributionIntegrity(tarball, dist.integrity, dist.shasum)
    const tarballSha256 = createHash('sha256').update(tarball).digest('hex')
    const downloadedAt = stableNow(this.now)
    const safeName = safeDirectoryName(packageName)
    const targetDir = path.join(this.downloadRoot, safeName, version)
    const tempDir = path.join(this.tempRoot, `${safeName}-${version}-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`)
    const tarballFile = `${safeName}-${version}.tgz`
    try {
      await mkdir(tempDir, { recursive: true })
      await writeFile(path.join(tempDir, tarballFile), tarball)
      const extraction = await extractPackageTarball(tarball, path.join(tempDir, 'package'), {
        maxUnpackedBytes: this.maxUnpackedBytes,
      })
      const extractedManifest = JSON.parse(await readFile(path.join(tempDir, 'package', 'package.json'), 'utf8'))
      if (extractedManifest?.name !== packageName || extractedManifest?.version !== version) {
        throw new ArchiveError('归档内 package.json 的包名或版本与发布清单不一致')
      }
      if (!(isRecord(extractedManifest.dsh) && isRecord(extractedManifest.dsh.bundle))) {
        throw new ArchiveError('归档内 package.json 没有声明 dsh.bundle')
      }
      const record = {
        id: `${packageName}@${version}:${downloadedAt}`,
        packageName,
        version,
        title: short(typeof rawManifest.description === 'string' && rawManifest.description ? rawManifest.description : packageName, 200),
        kind,
        fromVersion,
        requestedFor,
        runtimeVersion,
        compatibility,
        integrity,
        tarballSha256,
        tarballBytes: tarball.length,
        unpackedBytes: extraction.unpackedBytes,
        fileCount: extraction.fileCount,
        tarballPath: path.join(targetDir, tarballFile),
        packageDir: path.join(targetDir, 'package'),
        registry,
        downloadedAt,
      }
      await mkdir(path.dirname(targetDir), { recursive: true })
      if (existsSync(targetDir)) {
        const trash = path.join(this.tempRoot, `old-${safeName}-${version}-${Date.now()}-${Math.random().toString(16).slice(2)}`)
        await rename(targetDir, trash)
        try {
          await rename(tempDir, targetDir)
        } catch (error) {
          await rename(trash, targetDir).catch(() => {})
          throw error
        }
        await rm(trash, { recursive: true, force: true }).catch(() => {})
      } else {
        await rename(tempDir, targetDir)
      }
      // Persist the download before reporting it so the history survives a restart.
      const nextHistory = [record, ...this._history.filter(entry =>
        !(entry.packageName === record.packageName && entry.version === record.version))].slice(0, 50)
      this._history = nextHistory
      try {
        await this._atomicWriteJson(this.historyFile, nextHistory)
      } catch {
        // The files themselves are already safely in place; keep an in-memory history.
      }
      // Make the just-downloaded version visible to subsequent scans without
      // touching installed plugins or their profile state.
      return this._decorateDownload(record)
    } catch (error) {
      if (error instanceof RescueError) throw error
      throw new RescueError(`安装包已下载但无法安全解包：${short(errorMessage(error), 300)}`, {
        code: error instanceof ArchiveError ? 'archive' : 'download-failed',
        status: 422,
      })
    } finally {
      await rm(tempDir, { recursive: true, force: true }).catch(() => {})
    }
  }
}
