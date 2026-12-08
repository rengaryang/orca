import type { RuntimeBrowserUnavailableCause } from '../browser/installation/runtime-browser-commands-factory'
import type { RuntimeDegradation } from '../../../shared/remote-runtime/protocol/runtime-capability-degradation'
import {
  BROWSER_UNAVAILABLE_ERROR_CODE,
  browserUnavailableMessage
} from '../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import { BROWSER_HEADLESS_RUNTIME_CAPABILITY } from '../../../shared/browser/runtime/browser-runtime-capabilities'
import {
  TERMINAL_PERSISTENCE_UNAVAILABLE_CODE,
  TERMINAL_PERSISTENCE_DEGRADATION_CAPABILITY,
  TERMINAL_PERSISTENCE_UNAVAILABLE_MESSAGE
} from '../../../shared/remote-runtime/protocol/runtime-capability-degradation'

export function runtimeStatusDegradations(
  cause: RuntimeBrowserUnavailableCause | null,
  terminalDegradation: RuntimeDegradation | null,
  persistentPtysUnavailable: boolean
): RuntimeDegradation[] | undefined {
  if (!cause && !terminalDegradation && !persistentPtysUnavailable) {
    return undefined
  }
  const degradations: RuntimeDegradation[] = []
  if (cause) {
    degradations.push({
      code: BROWSER_UNAVAILABLE_ERROR_CODE,
      capability: BROWSER_HEADLESS_RUNTIME_CAPABILITY,
      message: browserUnavailableMessage(cause.reason, cause.detail),
      reason: cause.reason,
      ...(cause.detail ? { detail: cause.detail } : {})
    })
  }
  if (terminalDegradation) {
    degradations.push(terminalDegradation)
  }
  if (persistentPtysUnavailable) {
    degradations.push({
      code: TERMINAL_PERSISTENCE_UNAVAILABLE_CODE,
      capability: TERMINAL_PERSISTENCE_DEGRADATION_CAPABILITY,
      message: TERMINAL_PERSISTENCE_UNAVAILABLE_MESSAGE
    })
  }
  return degradations
}
