import type { OrcadManagedStopDiagnostics } from '../../../shared/remote-runtime/orcad-lifecycle/orcad-managed-runtime'
import { runTargetLifecycle } from '../../ipc/ssh/ssh-target-lifecycle-queue'
import {
  requireManagedOrcadEnvironment,
  resolveLinkedOrcadContext,
  managedOrcadInstallDir,
  managedOrcadSlot
} from './orcad-managed-runtime-context'
import { readManagedOrcadStopDiagnostics } from './orcad-managed-stop-diagnostics'

export async function getManagedOrcadStopDiagnostics(
  userDataPath: string,
  selector: string,
  signal?: AbortSignal
): Promise<OrcadManagedStopDiagnostics> {
  const { environment, deployment } = await requireManagedOrcadEnvironment(userDataPath, selector)
  return runTargetLifecycle(deployment.sshTargetId, async () => {
    const context = await resolveLinkedOrcadContext(environment, deployment, signal)
    const active = context.activationRecord.active
    if (!active) {
      throw new Error('No active managed slot to diagnose.')
    }
    return readManagedOrcadStopDiagnostics(
      managedOrcadSlot(context, deployment.remotePort, signal),
      managedOrcadInstallDir(context, active)
    )
  })
}
