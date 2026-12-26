import { gzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'

/** Build a minimal ustar archive in the same layout npm publishes (`package/...`). */
export function makeTarGz(files) {
  const chunks = []
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8')
    const header = Buffer.alloc(512, 0)
    const fullName = name.startsWith('package/') ? name : `package/${name}`
    header.write(fullName, 0, Math.min(100, Buffer.byteLength(fullName)), 'utf8')
    header.write('0000644\0', 100, 'ascii')
    header.write('0000000\0', 108, 'ascii')
    header.write('0000000\0', 116, 'ascii')
    header.write(`${data.length.toString(8).padStart(11, '0')}\0`, 124, 'ascii')
    header.write('00000000000\0', 136, 'ascii')
    header.write('        ', 148, 'ascii')
    header.write('0', 156, 'ascii')
    header.write('ustar\0', 257, 'ascii')
    header.write('00', 263, 'ascii')
    let checksum = 0
    for (const byte of header) checksum += byte
    header.write(`${checksum.toString(8).padStart(6, '0')}\0 `, 148, 'ascii')
    chunks.push(header, data)
    const padding = (512 - (data.length % 512)) % 512
    if (padding > 0) chunks.push(Buffer.alloc(padding, 0))
  }
  chunks.push(Buffer.alloc(1024, 0))
  return gzipSync(Buffer.concat(chunks))
}

export function integrityOf(buffer, algorithm = 'sha512') {
  return `${algorithm}-${createHash(algorithm).update(buffer).digest('base64')}`
}

export function pluginManifest(name, version, overrides = {}) {
  return {
    name,
    version,
    type: 'module',
    main: 'index.js',
    description: `${name} test fixture`,
    dsh: { bundle: { patch: './cordis.patch.yml' } },
    ...overrides,
  }
}

export function packageTarball(manifest, extraFiles = {}) {
  return makeTarGz({
    'package.json': JSON.stringify(manifest, null, 2),
    'index.js': 'export function apply() {}\n',
    'cordis.patch.yml': '- insert: []\n',
    ...extraFiles,
  })
}
