import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { RescueService, verifyDistributionIntegrity } from '../lib/service.js'
import { packageTarball, integrityOf, makeTarGz, pluginManifest } from './helpers.mjs'
import { RescueError } from '../lib/core.js'

const runtime = '0.3.0-rc.4'

function baseManifest(name, version, engines, extra = {}) {
  return pluginManifest(name, version, { engines, ...extra })
}

async function makeFixture(options = {}) {
  const files = new Map()
  const packuments = new Map()
  let base = ''
  let catalogRaw
  let server

  const addVersion = (name, version, manifest, tarOptions = {}) => {
    const tar = tarOptions.tar ?? packageTarball(manifest, tarOptions.extraFiles)
    const file = `${name.replace('/', '__')}-${version}.tgz`
    files.set(`/files/${file}`, tar)
    let current = packuments.get(name)
    if (!current) {
      current = { name, 'dist-tags': {}, versions: {} }
      packuments.set(name, current)
    }
    current.versions[version] = {
      ...manifest,
      dist: {
        tarball: `${base}/files/${file}`,
        integrity: integrityOf(tar),
        shasum: createHash('sha1').update(tar).digest('hex'),
        fileCount: 4,
      },
    }
    return current
  }
  const setLatest = (name, version) => { packuments.get(name)['dist-tags'].latest = version }

  const serverReady = new Promise(resolve => { server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1')
    const pathname = url.pathname
    const sendJson = (status, value) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(value))
    }
    if (pathname === '/catalog.json' && !options.catalogDown) {
      sendJson(200, catalogRaw)
      return
    }
    if (pathname === '/registry/dsh-plugin-catalog/latest') {
      sendJson(200, { version: '9.9.9', dist: { tarball: `${base}/files/catalog.tgz` } })
      return
    }
    if (pathname === '/files/catalog.tgz') {
      res.writeHead(200, { 'content-type': 'application/octet-stream' })
      res.end(makeTarGz({ 'package/plugins.json': JSON.stringify(catalogRaw) }))
      return
    }
    if (pathname.startsWith('/registry/')) {
      const name = decodeURIComponent(pathname.slice('/registry/'.length))
      const packument = packuments.get(name)
      if (packument) sendJson(200, packument)
      else sendJson(404, { error: 'not found' })
      return
    }
    if (files.has(pathname)) {
      res.writeHead(200, { 'content-type': 'application/octet-stream' })
      res.end(files.get(pathname))
      return
    }
    sendJson(404, { error: 'not found' })
  }) })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  base = `http://127.0.0.1:${server.address().port}`

  catalogRaw = {
    name: 'fixture-catalog',
    updated: '2026-12-17',
    plugins: [
      {
        name: 'alt-compatible', npm: 'alt-compatible', version: '2.0.0', category: ['fun'], stars: 50, downloads: 500,
        description: { zh: '可爱的桌面宠物：喂食、互动、陪伴与动画。', en: 'A desktop pet with feeding, interaction and animations.' },
        url: 'https://example.test/alt-compatible', page: 'https://example.test/p/alt-compatible',
      },
      {
        name: 'alt-bad', npm: 'alt-bad', version: '1.0.0', category: ['fun'], stars: 1, downloads: 2,
        description: { zh: '桌面宠物，陪聊与互动。', en: 'Another desktop pet.' },
        url: 'https://example.test/alt-bad', page: 'https://example.test/p/alt-bad',
      },
      {
        name: 'unrelated', npm: 'unrelated-plugin', version: '1.0.0', category: ['theme'], stars: 99, downloads: 99999,
        description: { zh: '动态壁纸与视频背景。', en: 'Live wallpaper with video backgrounds.' },
      },
      {
        name: 'healthy', npm: 'healthy-plugin', version: '1.1.0', category: ['tools'], stars: 70, downloads: 700,
        description: { zh: '用于整理文本的开发工具。', en: 'A developer utility for tidying text.' },
      },
    ],
  }

  const compat = { dsh: '^0.3.0-rc.1' }
  const old = { dsh: '^0.2.0-rc.1' }
  addVersion('alt-compatible', '1.5.0', baseManifest('alt-compatible', '1.5.0', compat, { description: '兼容版桌宠' }), {
    extraFiles: { 'asset.txt': 'compatible pet fixture\n' },
  })
  addVersion('alt-compatible', '2.0.0', baseManifest('alt-compatible', '2.0.0', { dsh: '^0.4.0' }, { description: '过新的桌宠' }))
  setLatest('alt-compatible', '2.0.0')
  addVersion('alt-bad', '1.0.0', baseManifest('alt-bad', '1.0.0', old))
  setLatest('alt-bad', '1.0.0')

  addVersion('healthy-plugin', '1.0.0', baseManifest('healthy-plugin', '1.0.0', compat))
  addVersion('healthy-plugin', '1.1.0', baseManifest('healthy-plugin', '1.1.0', compat, { description: 'Fresh healthy update' }), {
    extraFiles: { 'release.txt': 'hello from 1.1.0\n' },
  })
  setLatest('healthy-plugin', '1.1.0')

  const goodTar = packageTarball(baseManifest('tampered-alt', '1.0.0', compat))
  const badTar = packageTarball(baseManifest('tampered-alt', '1.0.0', compat), { 'tampered.txt': 'not the advertised bytes' })
  const tampered = addVersion('tampered-alt', '1.0.0', baseManifest('tampered-alt', '1.0.0', compat), { tar: goodTar })
  tampered.versions['1.0.0'].dist = {
    tarball: `${base}/files/tampered-alt-1.0.0-bad.tgz`,
    integrity: integrityOf(goodTar),
  }
  files.set('/files/tampered-alt-1.0.0-bad.tgz', badTar)
  setLatest('tampered-alt', '1.0.0')

  if (options.extraPackages) options.extraPackages({ addVersion, setLatest, files })

  const bundles = [
    {
      name: 'broken-plugin', version: '1.0.0', availability: 'profile', installed: true, official: false,
      enabled: true, removable: true, source: 'broken-plugin@1.0.0', update: 'registry',
      description: '桌面宠物：陪伴工作、喂食互动、动画与桌面挂件。',
      meta: { title: { zh: '桌宠', en: 'Desktop pet' }, description: { zh: '桌面宠物', en: 'Desktop pet' } },
      rows: [],
      error: {
        code: 'incompatible-version',
        diagnostic: 'broken-plugin@1.0.0 requires DSH ^0.2.0-rc.1',
        incompatible: [{ name: 'broken-plugin', version: '1.0.0', runtimeVersion: runtime, requirements: { 'engines.dsh': '^0.2.0-rc.1' } }],
      },
    },
    {
      name: 'healthy-plugin', version: '1.0.0', availability: 'profile', installed: true, official: false,
      enabled: true, removable: true, source: 'healthy-plugin@1.0.0', update: 'registry',
      description: 'A tiny developer utility for tidying text.',
      meta: { title: 'Healthy plugin' },
      rows: [{ rowId: 'healthy', moduleName: 'healthy-plugin', entryId: 'entry-healthy' }],
      overrides: [],
    },
    {
      name: 'local-tool', version: '0.1.0', availability: 'profile', installed: true, official: false,
      enabled: true, removable: true, source: 'file:C:/work/local-tool', description: 'A local-only helper.',
      rows: [{ rowId: 'local-tool', moduleName: 'local-tool', entryId: 'entry-local' }],
      overrides: [],
    },
  ]
  const runtimePlugins = [
    { entryId: 'entry-healthy', moduleName: 'healthy-plugin', enabled: true, fiberPhase: 'active' },
    { entryId: 'entry-local', moduleName: 'local-tool', enabled: true, fiberPhase: 'active' },
  ]
  const calls = { listVersions: [], listBundles: 0 }
  const pluginManager = {
    listBundles: async () => { calls.listBundles += 1; return structuredClone(bundles) },
    listPlugins: async () => structuredClone(runtimePlugins),
    listVersions: async (name) => {
      calls.listVersions.push(name)
      if (name === 'healthy-plugin') return {
        status: 'listed', installed: '1.0.0', registry: `${base}/registry/`, attempts: [], omitted: 0,
        versions: [
          { version: '1.1.0', publishedAt: '2026-12-18T00:00:00.000Z', tags: ['latest'], prerelease: false, bundle: true },
        ],
      }
      if (name === 'broken-plugin') return { status: 'listed', installed: '1.0.0', registry: `${base}/registry/`, attempts: [], omitted: 0, versions: [] }
      return { status: 'refused', problem: 'not-updatable', reason: 'not a registry package', attempts: [] }
    },
    registries: async () => ({ registry: `${base}/registry/`, fallbackRegistries: [], resolved: null }),
  }

  return {
    base, bundleNames: bundles.map(bundle => bundle.name), bundles, packuments, calls, pluginManager,
    catalogRaw,
    close: async () => { server.close(); await once(server, 'close') },
  }
}

async function withFixture(fn) {
  const fixture = await makeFixture()
  const dir = await mkdtemp(path.join(os.tmpdir(), 'dsh-plugin-rescue-test-'))
  try {
    return await fn(fixture, dir)
  } finally {
    await fixture.close()
    await rm(dir, { recursive: true, force: true })
  }
}

test('scan uses DSH version listing, validates alternatives live, and chooses a compatible fallback', async () => {
  await withFixture(async (fixture, dir) => {
    const service = new RescueService({
      pluginManager: fixture.pluginManager,
      runtimeVersion: runtime,
      downloadRoot: dir,
      options: { catalogUrl: `${fixture.base}/catalog.json` },
    })
    try {
      const report = await service.scan()
      assert.equal(report.runtimeVersion, runtime)
      assert.equal(report.summary.total, 3)
      assert.equal(report.summary.incompatible, 1)
      assert.equal(report.summary.compatible, 2)
      assert.equal(report.summary.updatesAvailable, 1)
      assert.equal(report.summary.replacementsReady, 1)
      assert.equal(report.catalog.entryCount, 4)
      assert.deepEqual(fixture.calls.listVersions.sort(), ['broken-plugin', 'healthy-plugin'])

      const broken = report.items.find(item => item.name === 'broken-plugin')
      assert.equal(broken.status, 'replace')
      assert.equal(broken.compatibility.code, 'incompatible')
      assert.deepEqual(broken.compatibility.requirements, { 'engines.dsh': '^0.2.0-rc.1' })
      assert.equal(broken.directUpdate.status, 'current')
      assert.equal(broken.alternatives.length, 1)
      assert.equal(broken.alternatives[0].packageName, 'alt-compatible')
      assert.equal(broken.alternatives[0].version, '1.5.0')
      assert.equal(broken.alternatives[0].latestVersion, '2.0.0')
      assert.equal(broken.alternatives[0].fellBackFromLatestTag, true)
      assert.equal(broken.alternatives[0].compatibility.accepted, true)
      assert.equal(broken.alternatives[0].verified, true)
      assert.equal(broken.alternatives.some(candidate => candidate.packageName === 'alt-bad'), false)
      assert.equal(broken.alternatives.some(candidate => candidate.packageName === 'unrelated-plugin'), false)

      const healthy = report.items.find(item => item.name === 'healthy-plugin')
      assert.equal(healthy.status, 'update')
      assert.equal(healthy.directUpdate.best.version, '1.1.0')
      assert.equal(healthy.directUpdate.status, 'available')

      const local = report.items.find(item => item.name === 'local-tool')
      assert.equal(local.status, 'ok')
      assert.equal(local.directUpdate.status, 'local')

      const state = await service.snapshot()
      assert.equal(state.scanning, false)
      assert.equal(state.report.checkedAt, report.checkedAt)
      assert.equal(state.runtimeVersion, runtime)
      assert.equal(state.downloads.length, 0)

      const onDemand = await service.findAlternatives('healthy-plugin')
      assert.equal(onDemand.state.status, 'none')
      assert.equal(onDemand.alternatives.length, 0)
      const afterOnDemand = await service.snapshot()
      assert.equal(afterOnDemand.report.items.find(item => item.name === 'healthy-plugin').alternativesState.status, 'none')
    } finally {
      service.dispose()
    }
  })
})

test('downloads a compatible replacement and update, verifies integrity, extracts safely and persists history', async () => {
  await withFixture(async (fixture, dir) => {
    const service = new RescueService({
      pluginManager: fixture.pluginManager,
      runtimeVersion: runtime,
      downloadRoot: dir,
      options: { catalogUrl: `${fixture.base}/catalog.json` },
    })
    try {
      await service.scan()
      const alternative = await service.download({ packageName: 'alt-compatible', version: '1.5.0' })
      assert.equal(alternative.kind, 'replacement')
      assert.equal(alternative.requestedFor, 'broken-plugin')
      assert.equal(alternative.fromVersion, null)
      assert.equal(alternative.integrity.algorithm, 'sha512')
      assert.equal(alternative.integrity.verified, true)
      assert.equal(alternative.compatibility.kind, 'declared')
      assert.equal(alternative.exists, true)
      assert.equal((await stat(alternative.tarballPath)).size, alternative.tarballBytes)
      const extracted = JSON.parse(await readFile(path.join(alternative.packageDir, 'package.json'), 'utf8'))
      assert.equal(extracted.name, 'alt-compatible')
      assert.equal(extracted.version, '1.5.0')
      assert.equal(await readFile(path.join(alternative.packageDir, 'asset.txt'), 'utf8'), 'compatible pet fixture\n')
      assert.equal(alternative.tarballSha256, createHash('sha256').update(await readFile(alternative.tarballPath)).digest('hex'))

      const update = await service.download({ packageName: 'healthy-plugin', version: '1.1.0', requestedFor: 'healthy-plugin' })
      assert.equal(update.kind, 'update')
      assert.equal(update.fromVersion, '1.0.0')
      assert.equal(await readFile(path.join(update.packageDir, 'release.txt'), 'utf8'), 'hello from 1.1.0\n')

      const state = await service.snapshot()
      assert.equal(state.downloads.length, 2)
      assert.equal(state.downloads[0].packageName, 'healthy-plugin')
      assert.equal(state.downloads.every(record => record.exists), true)
      const history = JSON.parse(await readFile(path.join(dir, 'downloads.json'), 'utf8'))
      assert.equal(history.length, 2)

      const restarted = new RescueService({
        pluginManager: fixture.pluginManager,
        runtimeVersion: runtime,
        downloadRoot: dir,
        options: { catalogUrl: `${fixture.base}/catalog.json` },
      })
      try {
        const restored = await restarted.snapshot()
        assert.equal(restored.downloads.length, 2)
        assert.equal(restored.report.checkedAt, state.report.checkedAt)
        assert.equal(restored.downloads.every(record => record.exists), true)
      } finally {
        restarted.dispose()
      }
    } finally {
      service.dispose()
    }
  })
})

test('download rejects incompatible, non-newer, tampered and malformed requests without leaving target files', async () => {
  await withFixture(async (fixture, dir) => {
    const service = new RescueService({
      pluginManager: fixture.pluginManager,
      runtimeVersion: runtime,
      downloadRoot: dir,
      options: { catalogUrl: `${fixture.base}/catalog.json` },
    })
    try {
      await assert.rejects(service.download({ packageName: 'alt-bad', version: '1.0.0' }), error =>
        error instanceof RescueError && error.code === 'incompatible')
      await assert.rejects(service.download({ packageName: 'alt-compatible', version: '2.0.0' }), error =>
        error instanceof RescueError && error.code === 'incompatible')
      await assert.rejects(service.download({ packageName: 'healthy-plugin', version: '1.0.0' }), error =>
        error instanceof RescueError && error.code === 'not-newer')
      await assert.rejects(service.download({ packageName: 'healthy-plugin', version: '^1.1.0' }), error =>
        error instanceof RescueError && error.code === 'invalid-version')
      await assert.rejects(service.download({ packageName: '../escape', version: '1.0.0' }), error =>
        error instanceof RescueError && error.code === 'invalid-package')
      await assert.rejects(service.download({ packageName: 'tampered-alt', version: '1.0.0' }), error =>
        error instanceof RescueError && error.code === 'integrity-mismatch')
      await assert.rejects(stat(path.join(dir, 'tampered-alt', '1.0.0')), error => error.code === 'ENOENT')
      await assert.rejects(service.download({ packageName: 'missing-package', version: '1.0.0' }), error =>
        error instanceof RescueError && error.code === 'registry-unavailable')
      const snapshot = await service.snapshot()
      assert.equal(snapshot.downloads.length, 0)
    } finally {
      service.dispose()
    }
  })
})

test('verifyDistributionIntegrity supports SHA-512 and legacy SHA-1 and rejects mismatches or absence', () => {
  const payload = Buffer.from('payload')
  const good = `sha512-${createHash('sha512').update(payload).digest('base64')}`
  assert.equal(verifyDistributionIntegrity(payload, good).algorithm, 'sha512')
  assert.equal(verifyDistributionIntegrity(payload, undefined, createHash('sha1').update(payload).digest('hex')).algorithm, 'sha1')
  assert.throws(() => verifyDistributionIntegrity(payload, `sha512-${Buffer.alloc(64).toString('base64')}`), error => error.code === 'integrity-mismatch')
  assert.throws(() => verifyDistributionIntegrity(payload, undefined, undefined), error => error.code === 'missing-integrity')
})

test('download resolves the runtime from DSH inventory without a prior scan or shell environment', async () => {
  await withFixture(async (fixture, dir) => {
    const previousInstall = process.env.DSH_INSTALL_DIR
    delete process.env.DSH_INSTALL_DIR
    const originalList = fixture.pluginManager.listBundles
    fixture.pluginManager.listBundles = async () => [
      ...(await originalList()),
      { name: '@deepseek-ai/dsh-base', version: runtime, installed: false, availability: 'installation', official: true, enabled: true, rows: [], overrides: [] },
    ]
    const service = new RescueService({
      pluginManager: fixture.pluginManager,
      downloadRoot: dir,
      options: { catalogUrl: `${fixture.base}/catalog.json` },
    })
    try {
      const record = await service.download({ packageName: 'alt-compatible', version: '1.5.0' })
      assert.equal(record.runtimeVersion, runtime)
      assert.equal(record.compatibility.accepted, true)
      assert.equal(record.kind, 'replacement')
    } finally {
      service.dispose()
      fixture.pluginManager.listBundles = originalList
      if (previousInstall !== undefined) process.env.DSH_INSTALL_DIR = previousInstall
    }
  })
})

test('catalog falls back to the npm-carried catalog when the public site is unavailable', async () => {
  const fixture = await makeFixture({ catalogDown: true })
  const dir = await mkdtemp(path.join(os.tmpdir(), 'dsh-plugin-rescue-test-'))
  const service = new RescueService({
    pluginManager: fixture.pluginManager,
    runtimeVersion: runtime,
    downloadRoot: dir,
    options: { catalogUrl: `${fixture.base}/catalog.json` },
  })
  try {
    const catalog = await service.getCatalog()
    assert.equal(catalog.entryCount, 4)
    assert.equal(catalog.source, 'npm:dsh-plugin-catalog@9.9.9')
    assert.equal(catalog.stale, false)
  } finally {
    service.dispose()
    await fixture.close()
    await rm(dir, { recursive: true, force: true })
  }
})
