import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildCatalogIndex,
  chooseBestListedVersion,
  evaluateCandidateCompatibility,
  isValidPackageName,
  normalizeCatalog,
  rankAlternatives,
  selectCompatibleVersion,
} from '../lib/core.js'

const runtime = '0.3.0-rc.4'

test('engines.dsh decides alone and prereleases participate in the range', () => {
  assert.equal(evaluateCandidateCompatibility({ engines: { dsh: '^0.3.0-rc.4' } }, runtime).accepted, true)
  assert.equal(evaluateCandidateCompatibility({ engines: { dsh: '^0.3.0-rc.1' } }, runtime).accepted, true)
  const old = evaluateCandidateCompatibility({ engines: { dsh: '^0.2.0-rc.1' } }, runtime)
  assert.equal(old.accepted, false)
  assert.equal(old.kind, 'incompatible')
  assert.deepEqual(old.requirements, { 'engines.dsh': '^0.2.0-rc.1' })
  assert.equal(evaluateCandidateCompatibility({ engines: { dsh: 'workspace:*' } }, runtime).accepted, false)
  assert.equal(evaluateCandidateCompatibility({ engines: { dsh: '' } }, runtime).accepted, false)
})

test('DSH peer ranges are checked when engines.dsh is absent', () => {
  const contract = {
    peerDependencies: {
      react: '>=16',
      '@deepseek-ai/cordis': '^99.0.0',
      '@deepseek-ai/dsh-mcp-client': '^0.1.1-rc.2 || >=0.2.0-rc.1 <0.3.0-0',
    },
  }
  const verdict = evaluateCandidateCompatibility(contract, runtime)
  assert.equal(verdict.accepted, false)
  assert.deepEqual(Object.keys(verdict.requirements), ['@deepseek-ai/dsh-mcp-client'])
  assert.equal(evaluateCandidateCompatibility({ peerDependencies: { '@deepseek-ai/dsh-tools': '^0.3.0-rc.4' } }, runtime).accepted, true)
  assert.equal(evaluateCandidateCompatibility({ peerDependencies: { '@deepseek-ai/dsh-tools': 'workspace:*' } }, runtime).accepted, true)
  assert.equal(evaluateCandidateCompatibility({ engines: { dsh: '^0.3.0-rc.4' }, peerDependencies: { '@deepseek-ai/dsh-tools': '^0.1.0' } }, runtime).accepted, true)
})

test('an undeclared manifest is accepted by the gate but marked undeclared', () => {
  const verdict = evaluateCandidateCompatibility({ name: 'x', version: '1.0.0' }, runtime)
  assert.equal(verdict.accepted, true)
  assert.equal(verdict.kind, 'undeclared')
  assert.equal(evaluateCandidateCompatibility({ peerDependencies: { react: '>=16' } }, runtime).kind, 'undeclared')
})

test('malformed or unknown-runtime manifests are rejected, not thrown', () => {
  assert.equal(evaluateCandidateCompatibility({ engines: { dsh: 12 } }, runtime).accepted, false)
  assert.equal(evaluateCandidateCompatibility({ peerDependencies: { '@deepseek-ai/dsh-tools': 12 } }, runtime).accepted, false)
  assert.equal(evaluateCandidateCompatibility({}, undefined).accepted, false)
})

test('selectCompatibleVersion falls back from an incompatible latest tag to a compatible release', () => {
  const packument = {
    name: 'candidate',
    'dist-tags': { latest: '2.0.0', next: '2.1.0-beta.1' },
    versions: {
      '1.0.0': { name: 'candidate', version: '1.0.0', dsh: { bundle: { patch: './p.yml' } }, engines: { dsh: '^0.2.0' } },
      '1.5.0': { name: 'candidate', version: '1.5.0', dsh: { bundle: { patch: './p.yml' } }, engines: { dsh: '^0.3.0-rc.1' } },
      '1.8.0': { name: 'candidate', version: '1.8.0', dsh: { bundle: { patch: './p.yml' } }, engines: { dsh: '^0.3.0-rc.1' }, deprecated: 'use 2' },
      '2.0.0': { name: 'candidate', version: '2.0.0', dsh: { bundle: { patch: './p.yml' } }, engines: { dsh: '^0.4.0' } },
      '2.1.0-beta.1': { name: 'candidate', version: '2.1.0-beta.1', dsh: { bundle: { patch: './p.yml' } }, engines: { dsh: '^0.3.0-rc.1 || ^0.4.0' } },
    },
  }
  const selected = selectCompatibleVersion(packument, runtime)
  assert.equal(selected.version, '1.5.0')
  assert.equal(selected.latestVersion, '2.0.0')
  assert.equal(selected.fellBackFromLatestTag, true)
  assert.equal(selected.compatibility.kind, 'declared')
  assert.equal(selected.checkedVersions, 5)
})

test('selectCompatibleVersion prefers latest tag, then stable, then prerelease; ignores non-bundles', () => {
  const eligible = { name: 'x', dsh: { bundle: {} }, engines: { dsh: '^0.3.0-rc.4' } }
  const packument = (tags, versions) => ({ name: 'x', 'dist-tags': tags, versions })
  assert.equal(selectCompatibleVersion(packument({ latest: '1.0.0' }, {
    '1.0.0': eligible, '1.1.0': eligible,
  }), runtime).version, '1.0.0')
  assert.equal(selectCompatibleVersion(packument({ latest: '2.0.0' }, {
    '1.1.0': eligible,
    '2.0.0': { ...eligible, dsh: {} },
    '2.1.0-beta.1': eligible,
  }), runtime).version, '1.1.0')
  assert.equal(selectCompatibleVersion(packument({ latest: '2.0.0' }, {
    '2.0.0': { ...eligible, dsh: {} },
    '2.1.0-beta.1': eligible,
  }), runtime).version, '2.1.0-beta.1')
  const none = selectCompatibleVersion(packument({ latest: '1.0.0' }, {
    '1.0.0': { ...eligible, engines: { dsh: '^0.2.0' } },
  }), runtime)
  assert.equal(none.version, null)
  assert.equal(none.reason, 'no-compatible-version')
})

test('chooseBestListedVersion prefers a compatible current stable release', () => {
  const versions = [
    { version: '3.0.0', bundle: true, prerelease: true, incompatible: { requirements: { 'engines.dsh': '^0.4' } } },
    { version: '2.0.0', bundle: true, prerelease: false, incompatible: {} },
    { version: '1.5.0', bundle: true, prerelease: false, deprecated: 'old' },
    { version: '1.9.0-beta.1', bundle: true, prerelease: true },
  ]
  // Newest first is what DSH returns, but the chooser is deliberately independent of order.
  assert.equal(chooseBestListedVersion(versions).version, '1.9.0-beta.1')
  versions.push({ version: '1.8.0', bundle: true, prerelease: false })
  assert.equal(chooseBestListedVersion(versions).version, '1.8.0')
  assert.equal(chooseBestListedVersion([
    { version: '2.0.0', bundle: true, prerelease: false, incompatible: {} },
  ]), null)
})

test('normalizeCatalog keeps only downloadable safe entries', () => {
  const normalized = normalizeCatalog({
    updated: '2026-12-17',
    plugins: [
      {
        name: 'Alpha', npm: 'alpha-plugin', version: '1.2.3', category: ['fun', 'ui'], stars: 4, downloads: 100,
        url: 'https://github.com/a/b', page: 'javascript:alert(1)',
        description: { zh: '中文', en: 'English' },
      },
      { name: 'Git only', npm: null, description: { en: 'ignored' } },
      { name: 'Bad', npm: '../escape', description: {} },
    ],
  })
  assert.equal(normalized.entries.length, 1)
  assert.equal(normalized.entries[0].npm, 'alpha-plugin')
  assert.deepEqual(normalized.entries[0].category, ['fun', 'ui'])
  assert.equal(normalized.entries[0].pageUrl, null)
  assert.equal(normalized.updatedAt, '2026-12-17')
  assert.equal(isValidPackageName('@scope/name'), true)
  assert.equal(isValidPackageName('@scope/../name'), false)
  assert.equal(isValidPackageName('a b'), false)
})

test('rankAlternatives finds a same-subject replacement across languages and excludes installed packages', () => {
  const installed = {
    name: 'my-desktop-pet',
    title: '桌宠',
    description: '桌面宠物：陪伴工作、喂食互动，支持随会话状态切换动画。',
  }
  const catalog = buildCatalogIndex([
    {
      key: 'pet-two', name: 'pet-two', npm: '@vendor/desktop-pet', version: '2.0.0',
      descriptionZh: '可爱的桌面宠物，支持喂食、互动和多种动画。', descriptionEn: 'A desktop pet with feeding and animations.',
      category: ['fun'], downloads: 100, stars: 10,
    },
    {
      key: 'wallpaper', name: 'wallpaper', npm: 'live-wallpaper', version: '1.0.0',
      descriptionZh: '动态壁纸和视频背景，支持本地壁纸库。', descriptionEn: 'Live wallpapers and video backgrounds.',
      category: ['theme'], downloads: 99999, stars: 50,
    },
    {
      key: 'self', name: 'my-desktop-pet', npm: 'my-desktop-pet', version: '1.0.0',
      descriptionZh: '桌面宠物', descriptionEn: 'desktop pet', category: ['fun'], downloads: 1, stars: 1,
    },
    {
      key: 'installed-other', name: 'other-pet', npm: 'already-installed', version: '1.0.0',
      descriptionZh: '桌面宠物', descriptionEn: 'desktop pet', category: ['fun'], downloads: 4, stars: 2,
    },
  ])
  const result = rankAlternatives(installed, catalog, { installedNames: ['my-desktop-pet', 'already-installed'] })
  assert.equal(result[0].packageName, '@vendor/desktop-pet')
  assert.equal(result[0].confidence, 'high')
  assert.ok(result[0].concepts.some(concept => concept.id === 'pet'))
  assert.equal(result.some(candidate => candidate.packageName === 'live-wallpaper'), false)
})

test('rankAlternatives matches MCP connectors across Chinese and English', () => {
  const installed = {
    name: 'dsh-mcp-connector',
    title: 'MCP 连接器',
    description: 'MCP连接器：专业 MCP 管理面板与 MCP 市场，通过大量 MCP 连接器接入数据源。',
  }
  const catalog = buildCatalogIndex([
    {
      key: 'mcp-registry', name: 'mcp-registry', npm: 'dsh-mcp-registry', version: '1.0.0',
      descriptionZh: 'MCP 连接器（stdio / streamable-http）的受治理注册表与管理入口。', descriptionEn: 'Governed registry for MCP connectors.',
      category: ['dev'], downloads: 10, stars: 3,
    },
    {
      key: 'weather', name: 'weather', npm: 'weather-mcp', version: '1.0.0',
      descriptionZh: '一个用于查询天气的 MCP 工具。', descriptionEn: 'A weather MCP tool.',
      category: ['tools'], downloads: 999, stars: 30,
    },
    {
      key: 'pet', name: 'pet', npm: 'desktop-pet', version: '1.0.0',
      descriptionZh: '桌面宠物', descriptionEn: 'Desktop pet.',
      category: ['fun'], downloads: 999, stars: 30,
    },
  ])
  const result = rankAlternatives(installed, catalog)
  assert.equal(result[0].packageName, 'dsh-mcp-registry')
  assert.ok(result[0].concepts.some(concept => concept.id === 'mcp'))
})
