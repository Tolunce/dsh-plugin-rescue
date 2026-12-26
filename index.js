/**
 * Host half of Plugin Rescue: service lifecycle, authenticated same-origin HTTP
 * endpoints for the Plugins-page tab, and the optional agent-facing tool.
 */
import { RescueError, isRecord, isValidPackageName } from './lib/core.js'
import { RescueService, detectRuntimeVersionFromEnv } from './lib/service.js'

export const inject = ['pluginManager']

const ROUTE_PREFIX = '/plugin-rescue'
const BODY_LIMIT = 32 * 1024

function json(res, status, payload, extraHeaders = {}) {
  if (res.headersSent || res.writableEnded) return
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...extraHeaders,
  })
  res.end(JSON.stringify(payload))
}

async function readJsonBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.length
    if (size > BODY_LIMIT) throw new RescueError('请求内容过大', { code: 'invalid-input', status: 413 })
    chunks.push(buffer)
  }
  if (size === 0) return {}
  let value
  try {
    value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new RescueError('请求内容不是有效的 JSON', { code: 'invalid-input', status: 400 })
  }
  if (!isRecord(value)) throw new RescueError('请求内容必须是一个 JSON 对象', { code: 'invalid-input', status: 400 })
  return value
}

function sameOriginOrBrowserAbsent(req) {
  if (req.headers['sec-fetch-site'] === 'cross-site') return false
  const origin = req.headers.origin
  if (origin === undefined) return true
  try {
    const parsed = new URL(origin)
    const host = req.headers.host
    if (host !== undefined && parsed.host !== host) return false
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'dsh-app:'
  } catch {
    return false
  }
}

function compactItem(item) {
  return {
    name: item.name,
    title: item.title,
    version: item.version,
    enabled: item.enabled,
    status: item.status,
    compatibility: item.compatibility,
    directUpdate: {
      status: item.directUpdate?.status ?? 'unknown',
      ...(item.directUpdate?.best ? { bestVersion: item.directUpdate.best.version, bestCompatibility: item.directUpdate.best.incompatible ? 'incompatible' : 'compatible' } : {}),
      ...(item.directUpdate?.latest ? { latestVersion: item.directUpdate.latest.version } : {}),
      ...(item.directUpdate?.blockedReason ? { blockedReason: item.directUpdate.blockedReason } : {}),
      ...(item.directUpdate?.reason ? { reason: item.directUpdate.reason } : {}),
    },
    alternatives: (item.alternatives ?? []).map(candidate => ({
      packageName: candidate.packageName,
      version: candidate.version,
      title: candidate.title,
      matchPercent: candidate.matchPercent,
      confidence: candidate.confidence,
      concepts: candidate.concepts,
      compatibility: candidate.compatibility,
      latestVersion: candidate.latestVersion,
    })),
    alternativesState: item.alternativesState,
  }
}

function toolOutput(action, value) {
  return {
    ok: true,
    action,
    ...value,
  }
}

function compactReport(report) {
  return {
    runtimeVersion: report.runtimeVersion,
    checkedAt: report.checkedAt,
    summary: report.summary,
    catalog: report.catalog,
    items: report.items.map(compactItem),
  }
}

function makeToolDefinition(service) {
  return {
    name: 'plugin_rescue',
    description: '检查 DSH 更新后的已安装插件兼容性，查找同名包的兼容新版或功能相近的替代插件，并把选定版本下载到独立目录。scan 只读；alternatives 会查询社区目录与 npm 注册表并校验实际兼容版本；download 会验证包声明、兼容性与发布包完整性后写入 Downloads/DSH-Plugin-Rescue，不安装、不启用、不卸载，也不修改 profile。完成 scan 后按 name 和 version 调用 download；download 只接受比已安装版本更新的同名包或尚未安装的替代包。',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['scan', 'alternatives', 'download'],
          description: 'scan：检查所有已安装的 profile 插件；alternatives：为一个已安装插件验证同功能替代；download：下载一个已校验的精确版本。',
        },
        packageName: { type: 'string', description: 'alternatives 时为已安装插件的包名；download 时为要下载的候选包名。' },
        version: { type: 'string', description: 'download 所需的精确版本号；只能来自 scan/alternatives 的结果，已是新版或替代版本。' },
        requestedFor: { type: 'string', description: 'download 替代包时，注明它要替代的已安装插件包名（可选；省略时按上次扫描的同功能匹配推断）。' },
        force: { type: 'boolean', description: 'scan 时忽略 6 小时社区目录缓存并强制刷新（DSH 版本检查本身每次都会重新访问）。' },
        limit: { type: 'number', description: 'alternatives 返回的已验证候选数量，1–5，默认 3。' },
      },
      required: ['action'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render(_args, value) {
        return [{ type: 'text', text: JSON.stringify(value, null, 2) }]
      },
    },
    async execute(args, exec) {
      const action = args?.action
      try {
        exec?.signal?.throwIfAborted?.()
        if (action === 'scan') {
          const report = await service.scan({ force: args.force === true })
          return toolOutput(action, compactReport(report))
        }
        if (action === 'alternatives') {
          if (!isValidPackageName(args.packageName)) {
            throw new RescueError('alternatives 需要 packageName', { code: 'invalid-input', status: 400 })
          }
          const result = await service.findAlternatives(args.packageName, { limit: args.limit })
          return toolOutput(action, {
            packageName: result.packageName,
            alternatives: result.alternatives.map(candidate => ({
              packageName: candidate.packageName,
              version: candidate.version,
              title: candidate.title,
              description: candidate.descriptionZh || candidate.descriptionEn,
              matchPercent: candidate.matchPercent,
              confidence: candidate.confidence,
              concepts: candidate.concepts,
              compatibility: candidate.compatibility,
              latestVersion: candidate.latestVersion,
              catalogVersion: candidate.catalogVersion,
              registry: candidate.registry,
            })),
            state: result.state,
            catalog: result.catalog,
          })
        }
        if (action === 'download') {
          if (!isValidPackageName(args.packageName) || typeof args.version !== 'string') {
            throw new RescueError('download 需要 packageName 和 version', { code: 'invalid-input', status: 400 })
          }
          const download = await service.download({
            packageName: args.packageName,
            version: args.version,
            requestedFor: args.requestedFor,
          })
          return toolOutput(action, { download })
        }
        throw new RescueError('action 必须是 scan、alternatives 或 download', { code: 'invalid-input', status: 400 })
      } catch (error) {
        return {
          ok: false,
          action: action ?? null,
          error: {
            code: error?.code ?? 'operation-error',
            message: error instanceof Error ? error.message : String(error),
          },
        }
      }
    },
  }
}

export function apply(ctx, config = {}) {
  const runtimeVersion = detectRuntimeVersionFromEnv()
  const service = new RescueService({
    pluginManager: ctx.pluginManager,
    runtimeVersion,
    options: isRecord(config) ? config : {},
  })
  ctx.effect(() => () => service.dispose(), 'dsh-plugin-rescue: service')

  const webServer = ctx.get('webServer')
  if (webServer) {
    const route = {
      kind: 'prefix',
      path: ROUTE_PREFIX,
      // Default auth for WebRoute is 'required'; stating it explicitly keeps
      // the endpoints behind DSH's own browser session on every transport.
      auth: 'required',
      handler: async (req, res) => {
        try {
          const url = new URL(req.url ?? '/', 'http://127.0.0.1')
          const subpath = url.pathname.slice(ROUTE_PREFIX.length).replace(/\/+$/u, '') || '/'
          if (subpath === '/api/state') {
            if (req.method !== 'GET') return json(res, 405, { ok: false, error: { code: 'method-not-allowed', message: 'GET only' } }, { allow: 'GET' })
            return json(res, 200, { ok: true, ...(await service.snapshot()) })
          }
          if (req.method !== 'POST') {
            if (subpath === '/api/scan' || subpath === '/api/download' || subpath === '/api/alternatives') {
              return json(res, 405, { ok: false, error: { code: 'method-not-allowed', message: 'POST only' } }, { allow: 'POST' })
            }
            return json(res, 404, { ok: false, error: { code: 'not-found', message: 'unknown endpoint' } })
          }
          if (!sameOriginOrBrowserAbsent(req)) {
            return json(res, 403, { ok: false, error: { code: 'origin-refused', message: '请求来源校验失败' } })
          }
          const body = await readJsonBody(req)
          if (subpath === '/api/scan') {
            const result = await service.startScan({ force: body.force === true })
            return json(res, 202, { ok: true, started: result.started })
          }
          if (subpath === '/api/download') {
            const record = await service.download({
              packageName: body.packageName,
              version: body.version,
              requestedFor: body.requestedFor,
            })
            return json(res, 200, { ok: true, download: record })
          }
          if (subpath === '/api/alternatives') {
            const result = await service.findAlternatives(body.packageName, { limit: body.limit })
            return json(res, 200, { ok: true, ...result })
          }
          return json(res, 404, { ok: false, error: { code: 'not-found', message: 'unknown endpoint' } })
        } catch (error) {
          const status = Number.isInteger(error?.status) ? error.status : 500
          const code = typeof error?.code === 'string' ? error.code : 'operation-error'
          const message = error instanceof Error ? error.message : String(error)
          if (!res.headersSent && !res.writableEnded) {
            json(res, status, { ok: false, error: { code, message } })
          }
        }
      },
    }
    ctx.effect(() => webServer.register(route), 'dsh-plugin-rescue: authenticated API route')
  }

  const tools = ctx.get('tools')
  if (tools) {
    ctx.effect(() => tools.register(makeToolDefinition(service)), 'dsh-plugin-rescue: plugin_rescue tool')
  }
}
