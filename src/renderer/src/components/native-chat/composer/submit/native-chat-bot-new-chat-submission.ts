import type { BotSessionStartMessageOutcome } from '../../../../../../shared/bots/bot-session-start-message'

export type BotNewChatIdentity = {
  sessionId: string
  clientOperationId: string
  clientMessageId: string
}

export function createBotNewChatSubmission(
  args: BotNewChatIdentity & {
    submit: (identity: BotNewChatIdentity) => Promise<BotSessionStartMessageOutcome>
    consume: (outcome: BotSessionStartMessageOutcome) => void
    release: () => void
    changed?: () => void
  }
) {
  const identity: BotNewChatIdentity = {
    sessionId: args.sessionId,
    clientOperationId: args.clientOperationId,
    clientMessageId: args.clientMessageId
  }
  let state: 'ready' | 'pending' | 'accepted' | 'refused' | 'unknown' = 'ready'
  let reason: string | undefined
  let flight: Promise<BotSessionStartMessageOutcome> | undefined
  let admittedSessionId = identity.sessionId
  const result = (): BotSessionStartMessageOutcome => ({
    sessionId: admittedSessionId,
    messageOutcome: state === 'accepted' || state === 'refused' ? state : 'unknown',
    ...(reason ? { reason } : {})
  })
  const settle = (outcome: BotSessionStartMessageOutcome) => {
    if (state === 'accepted' || state === 'refused') {
      return outcome
    }
    state = outcome.messageOutcome
    reason = outcome.reason
    if (state === 'accepted') {
      admittedSessionId = outcome.sessionId
    }
    if (state === 'accepted') {
      args.consume(outcome)
    }
    if (state !== 'unknown') {
      args.release()
    }
    args.changed?.()
    return outcome
  }
  const run = (retry = false): Promise<BotSessionStartMessageOutcome> => {
    if (flight) {
      return flight
    }
    if (state !== 'ready' && !(retry && state === 'unknown')) {
      return Promise.resolve(result())
    }
    state = 'pending'
    args.changed?.()
    flight = args
      .submit(identity)
      .catch((): BotSessionStartMessageOutcome => ({
        sessionId: identity.sessionId,
        messageOutcome: 'unknown',
        reason: 'The host response was lost. Check the same submission before sending again.'
      }))
      .then(settle)
      .finally(() => {
        flight = undefined
        args.changed?.()
      })
    return flight
  }
  return {
    get state() {
      return state
    },
    get reason() {
      return reason
    },
    reconcile: settle,
    run: () => run(),
    retry: () => run(true)
  }
}
