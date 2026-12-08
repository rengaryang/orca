import { realpath } from 'node:fs/promises'
import path from 'node:path'
import { resolveCommandOnLocalPath } from '../ipc/command-path/command-path-resolver'
import { buildLocalPreflightEnv } from '../ipc/preflight/preflight-local-env'

/** A compatibility shim must not register the custom executable as another agent. */
export async function traeCommandIsTraex(command: string): Promise<boolean> {
  const resolved = await resolveCommandOnLocalPath(command, { env: buildLocalPreflightEnv() })
  if (!resolved) {
    return false
  }
  const target = await realpath(resolved)
  return /^traex(?:\.(?:exe|cmd|bat|ps1))?$/i.test(path.basename(target))
}
