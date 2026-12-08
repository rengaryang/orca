import type { BotSessionStartMessageOutcome } from '../../shared/bots/bot-session-start-message'
import type { StructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-host'
import { isDefinitiveAgentSessionCreateRefusal } from '../../shared/agent-session/failures/agent-session-definitive-refusal'
import type { AgentSessionWireRefusal } from '../../shared/agent-session/failures/agent-session-wire-refusals'

export type BotMessageReceiptIdentity = {
  sessionId: string
  clientOperationId: string
  clientMessageId: string
  callerKey: string
  fingerprint: string
}

export async function botSessionMessageReceipt(
  host: Pick<StructuredAgentSessionHost, 'deps' | 'journalReads'>,
  identity: BotMessageReceiptIdentity,
  refusal?: AgentSessionWireRefusal,
  readOnly = false
): Promise<BotSessionStartMessageOutcome> {
  const { sessionId, callerKey, fingerprint, clientOperationId, clientMessageId } = identity
  const outcome = (
    messageOutcome: BotSessionStartMessageOutcome['messageOutcome'],
    reason?: string
  ) => ({ sessionId, messageOutcome, ...(reason ? { reason } : {}) })
  try {
    const operation = host.deps.store.getOperationRow(callerKey, clientOperationId)
    if (
      operation &&
      (operation.fingerprint !== fingerprint ||
        (operation.outcome.status === 'succeeded' &&
          operation.outcome.sessionId !== undefined &&
          operation.outcome.sessionId !== sessionId))
    ) {
      return outcome('refused', 'operation_payload_mismatch')
    }
    const read = await host.deps.store.readCommandReceipt({ kind: 'global' }, clientMessageId)
    if (read.verdict === 'unreadable') {
      return outcome('unknown', 'receipt_unreadable')
    }
    if (read.verdict === 'readable') {
      const receipt = read.receipt
      if (readOnly && receipt.callerKey !== callerKey) {
        return outcome('unknown')
      }
      if (
        receipt.sessionId !== sessionId ||
        receipt.callerKey !== callerKey ||
        receipt.fingerprint !== fingerprint ||
        receipt.method !== 'agentSession.create'
      ) {
        return outcome('refused', 'message_payload_mismatch')
      }
      if (receipt.status === 'rejected') {
        return outcome('refused', 'message_not_admitted')
      }
      const submission = readOnly
        ? await host.deps.journalDatabase.readers
            .point({ sessionId, operation: { kind: 'submission', clientMessageId } })
            .then((result) => (result.kind === 'submission' ? result.submission : undefined))
        : await (await host.journalReads(sessionId)).submission(clientMessageId)
      return submission ? outcome('accepted') : outcome('unknown', 'submission_unconfirmed')
    }
    if (
      !operation &&
      refusal &&
      (refusal.createAttemptRefusedBeforeCommit ||
        isDefinitiveAgentSessionCreateRefusal(refusal.code) ||
        [
          'agent_session_operation_invalid',
          'agent_session_operation_conflict',
          'agent_session_operation_expired',
          'agent_session_conflict'
        ].includes(refusal.code))
    ) {
      return outcome('refused', refusal.code)
    }
    return outcome('unknown', refusal?.code ?? 'admission_unconfirmed')
  } catch {
    return outcome('unknown', 'receipt_unavailable')
  }
}
