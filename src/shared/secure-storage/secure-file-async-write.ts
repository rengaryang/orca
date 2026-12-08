import { renameSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { dirname } from 'node:path'
import { writeSecureFile } from './secure-file'
import { stageSecureFile } from './secure-file-stage'
import {
  createWindowsCredentialStage,
  hardenWindowsCredentialPath
} from './windows-credential-file-io'
import { bestEffortFsyncDirectory } from './secure-file-directory-sync'
export { bestEffortFsyncDirectory } from './secure-file-directory-sync'

type SecureWriteAsyncOptions = {
  durable?: boolean
  shouldPublish?: () => boolean
  onPublished?: () => void
}

/** Preserve the existing conditional same-turn publication contract for artifact clears.
 * Bot durable state uses writeSerializedSecureFile instead; do not weaken this disk-lifecycle fence. */
export async function writeSecureFileAsync(
  targetPath: string,
  contents: string,
  options: SecureWriteAsyncOptions = {}
): Promise<boolean> {
  if (process.platform === 'win32') {
    return writeSecureFile(targetPath, contents, options)
  }
  let stage: string | undefined
  try {
    stage = await stageSecureFile(
      targetPath,
      contents,
      options.durable ?? false,
      {
        platform: process.platform,
        windowsStage: createWindowsCredentialStage,
        windowsDirectory: hardenWindowsCredentialPath
      },
      (path) => {
        stage = path
      }
    )
    if (options.shouldPublish && !options.shouldPublish()) {
      await rm(stage, { force: true })
      return false
    }
    renameSync(stage, targetPath)
  } catch (error) {
    if (stage) {
      await rm(stage, { force: true })
    }
    throw error
  }
  options.onPublished?.()
  if (options.durable) {
    await bestEffortFsyncDirectory(dirname(targetPath))
  }
  return true
}
