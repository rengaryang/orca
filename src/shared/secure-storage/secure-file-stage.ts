import { randomBytes } from 'node:crypto'
import { chmod, mkdir, open } from 'node:fs/promises'
import { dirname } from 'node:path'
import type {
  createWindowsCredentialStage,
  hardenWindowsCredentialPath
} from './windows-credential-file-io'

export type SecureFileStageIo = {
  platform: NodeJS.Platform
  windowsStage: typeof createWindowsCredentialStage
  windowsDirectory: typeof hardenWindowsCredentialPath
}

/** One shared staging protocol; Windows writes only after private ACL creation succeeds. */
export async function stageSecureFile(
  target: string,
  contents: string,
  durable: boolean,
  io: SecureFileStageIo,
  stageReady: (path: string) => void
): Promise<string> {
  const dir = dirname(target)
  await mkdir(dir, { recursive: true, mode: 0o700 })
  if (io.platform === 'win32') {
    if (!(await io.windowsDirectory(dir, true))) {
      throw new Error('Secure Windows directory protection is unavailable')
    }
  } else {
    await chmod(dir, 0o700)
  }
  const path = `${target}.${process.pid}.${randomBytes(8).toString('hex')}.tmp`
  stageReady(path)
  if (io.platform === 'win32') {
    if (!(await io.windowsStage(path, contents, true, durable))) {
      throw new Error('Secure Windows file protection is unavailable')
    }
  } else {
    const handle = await open(path, 'wx', 0o600)
    try {
      await handle.writeFile(contents, 'utf8')
      await handle.chmod(0o600)
      if (durable) {
        await handle.sync()
      }
    } finally {
      await handle.close()
    }
  }
  return path
}
