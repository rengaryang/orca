import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { parseAgentSessionOperationTimestamp } from '../../../../../shared/agent-session/lifecycle/operations/agent-session-host-authority'

export type NativeChatPendingNewChatSend = {
  sessionId: string
  clientOperationId: string
  clientMessageId: string
  target: RuntimeClientTarget
  botId: string
  workspaceId: string
  heldDraftScope: string
  fingerprint: string
  state: 'pending' | 'unknown'
}

export function parseNativeChatPendingNewChatSend(
  value: unknown
): NativeChatPendingNewChatSend | null {
  if (!value || typeof value !== 'object') {
    return null
  }
  const v = value as Record<string, unknown>
  const string = (key: string) =>
    typeof v[key] === 'string' && v[key].length > 0 && v[key].length <= 512
  if (
    ![
      'sessionId',
      'clientOperationId',
      'clientMessageId',
      'botId',
      'workspaceId',
      'heldDraftScope'
    ].every(string) ||
    typeof v.fingerprint !== 'string' ||
    !/^[0-9a-f]{64}$/.test(v.fingerprint) ||
    parseAgentSessionOperationTimestamp(String(v.clientOperationId)) === null ||
    (v.state !== 'pending' && v.state !== 'unknown')
  ) {
    return null
  }
  const target = v.target
  if (!target || typeof target !== 'object' || !('kind' in target)) {
    return null
  }
  if (
    target.kind !== 'local' &&
    (target.kind !== 'environment' ||
      !('environmentId' in target) ||
      typeof target.environmentId !== 'string' ||
      target.environmentId === '')
  ) {
    return null
  }
  return {
    sessionId: String(v.sessionId),
    clientOperationId: String(v.clientOperationId),
    clientMessageId: String(v.clientMessageId),
    botId: String(v.botId),
    workspaceId: String(v.workspaceId),
    heldDraftScope: String(v.heldDraftScope),
    fingerprint: v.fingerprint,
    state: v.state,
    target:
      target.kind === 'local'
        ? { kind: 'local' }
        : {
            kind: 'environment',
            environmentId: String('environmentId' in target ? target.environmentId : '')
          }
  }
}
