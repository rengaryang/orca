import { rename, rm } from 'node:fs/promises'
import { dirname } from 'node:path'
import { bestEffortFsyncDirectory } from './secure-file-directory-sync'
import { serializeSecureFileChange } from './secure-file-publication-order'
import { stageSecureFile, type SecureFileStageIo } from './secure-file-stage'
import {
  createWindowsCredentialStage,
  hardenWindowsCredentialPath
} from './windows-credential-file-io'

type Options = { durable?: boolean; shouldPublish?: () => boolean; onPublished?: () => void }

/** For serialized Bot state, whose fence is independent memory identity, not replaceable disk state.
 * All writes/clears of that state must use this queue; not for artifact lifecycle predicates. */
export function createSerializedSecureFileWriter(
  io: SecureFileStageIo & { rename: typeof rename }
) {
  return (target: string, contents: string, options: Options = {}): Promise<boolean> =>
    serializeSecureFileChange(target, async () => {
      let stage: string | undefined
      let published = false
      try {
        stage = await stageSecureFile(target, contents, options.durable ?? false, io, (path) => {
          stage = path
        })
        if (options.shouldPublish && !options.shouldPublish()) {
          return false
        }
        await io.rename(stage, target)
        published = true
        if (options.shouldPublish && !options.shouldPublish()) {
          await rm(target, { force: true })
          if (options.durable) {
            await bestEffortFsyncDirectory(dirname(target))
          }
          return false
        }
        options.onPublished?.()
        if (options.durable) {
          await bestEffortFsyncDirectory(dirname(target))
        }
        return true
      } finally {
        if (!published && stage) {
          await rm(stage, { force: true })
        }
      }
    })
}

export const writeSerializedSecureFile = createSerializedSecureFileWriter({
  platform: process.platform,
  rename,
  windowsStage: createWindowsCredentialStage,
  windowsDirectory: hardenWindowsCredentialPath
})
