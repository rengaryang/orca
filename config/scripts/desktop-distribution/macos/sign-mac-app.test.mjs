import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import {
  ORCAD_MOBILE_WEB_MANIFEST,
  ORCAD_NODE_RUNTIME_MARKER_FILENAME,
  ORCAD_SERVER_TARGET_FILENAME,
  orcadTemplateCommonFilenames,
  orcadTemplateTargetFilenames
} from '../../../../src/shared/remote-runtime/orcad-distribution/orcad-artifacts.ts'
import {
  ORCAD_TEMPLATE_TARGETS,
  pinnedNodeRuntimeAsset
} from '../../../../src/shared/node-runtime/node-runtime-pin.ts'
import { signMacApp } from './sign-mac-app.mjs'

const require = createRequire(import.meta.url)
const {
  verifyPackagedOrcadTemplate
} = require('../../orcad-distribution/template/verify-packaged-orcad-template.cjs')
const roots = []
afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true })
  }
})

function fixture() {
  const app = mkdtempSync(join(tmpdir(), 'orca-template-sign-'))
  roots.push(app)
  const resources = join(app, 'Contents', 'Resources')
  const template = join(resources, 'orcad-template')
  const hash = (path) => createHash('sha256').update(readFileSync(path)).digest('hex')
  const write = (path, bytes) => {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, bytes)
    return hash(path)
  }
  const commonSha256 = Object.fromEntries(
    orcadTemplateCommonFilenames(['out/mobile-web/index.html']).map((filename) => [
      filename,
      write(
        join(template, filename),
        filename === ORCAD_MOBILE_WEB_MANIFEST ? '{"assets":[{"path":"index.html"}]}' : filename
      )
    ])
  )
  const targets = Object.fromEntries(
    ORCAD_TEMPLATE_TARGETS.map((target) => [
      target,
      {
        files: Object.fromEntries(
          orcadTemplateTargetFilenames(target).map((filename) => [
            filename,
            write(
              join(template, 'targets', target, filename),
              filename === ORCAD_SERVER_TARGET_FILENAME
                ? `${target}\n`
                : filename === ORCAD_NODE_RUNTIME_MARKER_FILENAME
                  ? `${pinnedNodeRuntimeAsset(target).executableSha256}\n`
                  : `${target}:${filename}`
            )
          ])
        )
      }
    ])
  )
  write(
    join(template, 'orcad-template.json'),
    JSON.stringify({ schemaVersion: 3, commonSha256, targets })
  )
  return {
    app,
    resources,
    watcher: join(
      template,
      'targets',
      'darwin-arm64',
      'node_modules',
      '@parcel',
      'watcher',
      'watcher.node'
    )
  }
}

it('keeps sealed managed artifacts intact when an outer signer omits builder signIgnore', async () => {
  const { app, resources, watcher } = fixture()
  await signMacApp(
    { app },
    {
      retry: (run) => run(),
      sign: async ({ ignore }) => {
        const filters = Array.isArray(ignore) ? ignore : ignore ? [ignore] : []
        if (
          !filters.some((filter) =>
            typeof filter === 'function' ? filter(watcher) : watcher.match(filter)
          )
        ) {
          writeFileSync(watcher, 'post-seal-signature')
        }
      }
    }
  )
  expect(() => verifyPackagedOrcadTemplate(resources)).not.toThrow()
})

it('rejects post-sign changes instead of resealing untrusted bytes', async () => {
  const { app, watcher } = fixture()
  await expect(
    signMacApp(
      { app },
      {
        retry: (run) => run(),
        sign: async () => writeFileSync(watcher, 'unexpected-post-seal-change')
      }
    )
  ).rejects.toThrow('darwin-arm64 node_modules/@parcel/watcher/watcher.node checksum mismatch')
})

it('rejects a signer changing both native bytes and their manifest digest', async () => {
  const { app, resources, watcher } = fixture()
  await expect(
    signMacApp(
      { app },
      {
        retry: (run) => run(),
        sign: async () => {
          writeFileSync(watcher, 'post-seal-native-and-manifest')
          const manifestPath = join(resources, 'orcad-template', 'orcad-template.json')
          const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
          manifest.targets['darwin-arm64'].files['node_modules/@parcel/watcher/watcher.node'] =
            createHash('sha256').update(readFileSync(watcher)).digest('hex')
          writeFileSync(manifestPath, JSON.stringify(manifest))
        }
      }
    )
  ).rejects.toThrow('template manifest changed during signing')
})

it('rejects a template root symlink to an external valid template', async () => {
  const external = fixture()
  const app = mkdtempSync(join(tmpdir(), 'orca-template-symlink-'))
  roots.push(app)
  const resources = join(app, 'Contents', 'Resources')
  mkdirSync(resources, { recursive: true })
  symlinkSync(
    join(external.resources, 'orcad-template'),
    join(resources, 'orcad-template'),
    'junction'
  )
  await expect(
    signMacApp(
      { app },
      {
        retry: (run) => run(),
        sign: async () => {}
      }
    )
  ).rejects.toThrow('template root must be a real directory')
})
