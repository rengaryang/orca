import { lstatSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const require = createRequire(import.meta.url)
const {
  orcadTemplateMacSignIgnore
} = require('../../orcad-distribution/template/packaged-orcad-template.cjs')
const {
  verifyPackagedOrcadTemplate
} = require('../../orcad-distribution/template/verify-packaged-orcad-template.cjs')

// serve-sim launches these with `simctl spawn`, whose DYLD_ROOT_PATH the hardened runtime drops (#40509).
const IOS_SIMULATOR_HELPER_PATHS = [
  '/node_modules/serve-sim/dist/simduo/serve-sim-duo-hid',
  '/node_modules/serve-sim/dist/simax/serve-sim-ax-settings'
]
const IOS_SIMULATOR_HELPER_ENTITLEMENTS = ['com.apple.security.cs.allow-dyld-environment-variables']

export async function signMacApp(options, { sign, retry }) {
  const resourcesDir = join(options.app, 'Contents', 'Resources')
  const templateDir = join(resourcesDir, 'orcad-template')
  const templateRoot = lstatSync(templateDir, { throwIfNoEntry: false })
  let trustedManifestBytes
  if (templateRoot) {
    verifyPackagedOrcadTemplate(resourcesDir)
    trustedManifestBytes = readFileSync(join(templateDir, 'orcad-template.json'))
    verifyPackagedOrcadTemplate(resourcesDir, undefined, trustedManifestBytes)
  }
  const ignore = [
    ...(Array.isArray(options.ignore) ? options.ignore : options.ignore ? [options.ignore] : []),
    ...orcadTemplateMacSignIgnore
  ]
  const optionsForFile = (filePath, context) => {
    const fileOptions = options.optionsForFile?.(filePath, context)
    return IOS_SIMULATOR_HELPER_PATHS.some((helperPath) => filePath.endsWith(helperPath))
      ? { ...fileOptions, entitlements: IOS_SIMULATOR_HELPER_ENTITLEMENTS }
      : fileOptions
  }
  // A custom signer bypasses electron-builder's retry wrapper.
  const result = await retry(
    () => sign({ ...options, ignore, optionsForFile, batchCodesignCalls: true }),
    {
      retries: 3,
      interval: 5000,
      backoff: 5000
    }
  )
  if (trustedManifestBytes) {
    verifyPackagedOrcadTemplate(resourcesDir, undefined, trustedManifestBytes)
  }
  return result
}

export default async function sign(options) {
  const { sign: signApplication } = await import('@electron/osx-sign')
  const builderRequire = createRequire(createRequire(import.meta.url).resolve('electron-builder'))
  const require = createRequire(builderRequire.resolve('app-builder-lib'))
  const { retry } = require('builder-util')
  const started = performance.now()
  await signMacApp(options, { sign: signApplication, retry })
  console.log(
    `[mac-sign] batched signing completed in ${Math.round(performance.now() - started)}ms`
  )
}
