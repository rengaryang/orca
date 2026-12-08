import { open } from 'node:fs/promises'

const UNSUPPORTED_DIRECTORY_FSYNC_CODES = new Set(['EINVAL', 'ENOTSUP', 'EOPNOTSUPP'])

/** Flushes a directory entry off-thread; unsupported directory fsync is explicitly skipped. */
export async function bestEffortFsyncDirectory(directory: string): Promise<void> {
  if (process.platform === 'win32') {
    return
  }
  try {
    const handle = await open(directory, 'r')
    try {
      await handle.sync()
    } finally {
      await handle.close()
    }
  } catch (error) {
    const code = error instanceof Error && 'code' in error ? error.code : undefined
    if (typeof code !== 'string' || !UNSUPPORTED_DIRECTORY_FSYNC_CODES.has(code)) {
      throw error
    }
  }
}
