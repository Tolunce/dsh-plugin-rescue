/** Safe, dependency-free extraction of npm's gzipped package tarballs. */
import { gunzipSync } from 'node:zlib'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

export class ArchiveError extends Error {
  constructor(message) {
    super(message)
    this.name = 'ArchiveError'
    this.code = 'archive'
  }
}

function cString(buffer, start, length) {
  const slice = buffer.subarray(start, start + length)
  const end = slice.indexOf(0)
  return slice.subarray(0, end === -1 ? slice.length : end).toString('utf8')
}

function parseSize(header) {
  if ((header[124] & 0x80) !== 0) {
    let value = 0n
    for (let index = 125; index < 136; index += 1) value = (value << 8n) | BigInt(header[index])
    const number = Number(value)
    if (!Number.isSafeInteger(number) || number < 0) throw new ArchiveError('无法解析归档文件大小')
    return number
  }
  const raw = cString(header, 124, 12).trim()
  if (raw === '') return 0
  if (!/^[0-7]+$/.test(raw)) throw new ArchiveError('归档头中的文件大小不是八进制数')
  return Number.parseInt(raw, 8)
}

function parsePax(data) {
  const fields = {}
  let offset = 0
  while (offset < data.length) {
    const space = data.indexOf(0x20, offset)
    if (space === -1) break
    const length = Number.parseInt(data.subarray(offset, space).toString('ascii'), 10)
    if (!Number.isInteger(length) || length <= 0 || offset + length > data.length) break
    const record = data.subarray(space + 1, offset + length - 1).toString('utf8')
    const equals = record.indexOf('=')
    if (equals > 0) fields[record.slice(0, equals)] = record.slice(equals + 1)
    offset += length
  }
  return fields
}

function safeEntryPath(rawName) {
  if (typeof rawName !== 'string' || rawName.length === 0) throw new ArchiveError('归档条目缺少文件名')
  if (rawName.includes('\\') || rawName.includes('\0')) throw new ArchiveError(`归档条目名称非法：${rawName}`)
  const stripped = rawName.replace(/\/+$/u, '')
  if (stripped.startsWith('/') || /^[A-Za-z]:/.test(stripped)) throw new ArchiveError(`归档条目使用绝对路径：${rawName}`)
  const segments = stripped.split('/')
  if (segments.some(segment => segment === '' || segment === '.' || segment === '..')) {
    throw new ArchiveError(`归档条目路径越界：${rawName}`)
  }
  if (segments[0] !== 'package' || segments.length < 2) {
    throw new ArchiveError(`npm 归档条目不在 package/ 下：${rawName}`)
  }
  return segments.slice(1).join('/')
}

/** Iterate regular files from a gzipped tar archive, validating every path. */
export function* iteratePackageFiles(gzipBuffer, options = {}) {
  const maxUnpackedBytes = Number(options.maxUnpackedBytes ?? 512 * 1024 * 1024)
  let tar
  try {
    tar = gunzipSync(gzipBuffer, { maxOutputLength: maxUnpackedBytes })
  } catch (error) {
    throw new ArchiveError(`无法解压归档：${error instanceof Error ? error.message : String(error)}`)
  }
  let offset = 0
  let longName = null
  let paxPath = null
  let fileCount = 0
  let unpackedBytes = 0
  const seen = new Set()
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512)
    if (header.every(byte => byte === 0)) break
    const name = cString(header, 0, 100)
    const size = parseSize(header)
    const type = String.fromCharCode(header[156] || 0x30)
    if (offset + 512 + size > tar.length) throw new ArchiveError('归档内容被截断')
    const data = tar.subarray(offset + 512, offset + 512 + size)
    offset += 512 + Math.ceil(size / 512) * 512

    if (type === 'L') {
      longName = cString(data, 0, data.length)
      continue
    }
    if (type === 'x' || type === 'g') {
      const fields = parsePax(data)
      if (fields.path !== undefined) paxPath = fields.path
      continue
    }
    if (type === 'K') continue

    const rawName = paxPath ?? longName ?? (cString(header, 345, 155) ? `${cString(header, 345, 155)}/${name}` : name)
    longName = null
    paxPath = null
    if (type === '5') {
      safeEntryPath(rawName)
      continue
    }
    if (type === '1' || type === '2') {
      throw new ArchiveError(`出于安全考虑，不自动解压归档中的符号链接：${rawName}`)
    }
    if (type !== '0' && type !== '\0' && type !== '7') continue
    const relativePath = safeEntryPath(rawName)
    if (seen.has(relativePath)) throw new ArchiveError(`归档包含重复条目：${relativePath}`)
    seen.add(relativePath)
    fileCount += 1
    unpackedBytes += size
    yield { path: relativePath, data, size }
  }
  if (fileCount === 0) throw new ArchiveError('归档里没有可解压的普通文件')
  yield { done: true, fileCount, unpackedBytes }
}

/** Extract every regular file beneath `destination`; never follows archive links. */
export async function extractPackageTarball(gzipBuffer, destination, options = {}) {
  const root = path.resolve(destination)
  let fileCount = 0
  let unpackedBytes = 0
  for (const entry of iteratePackageFiles(gzipBuffer, options)) {
    if (entry.done) {
      fileCount = entry.fileCount
      unpackedBytes = entry.unpackedBytes
      break
    }
    const target = path.resolve(root, entry.path)
    if (target !== root && !target.startsWith(root + path.sep)) throw new ArchiveError(`归档条目路径越界：${entry.path}`)
    await mkdir(path.dirname(target), { recursive: true })
    await writeFile(target, entry.data, { flag: 'wx' })
  }
  return { fileCount, unpackedBytes }
}

/** Read one named file (npm-style `package/<path>`) from a gzipped tar without writing it. */
export function readFileFromPackageTarball(gzipBuffer, wanted, options = {}) {
  const inner = wanted.startsWith('package/') ? wanted.slice('package/'.length) : wanted
  for (const entry of iteratePackageFiles(gzipBuffer, options)) {
    if (entry.done) break
    if (entry.path === inner) return Buffer.from(entry.data)
  }
  return null
}
