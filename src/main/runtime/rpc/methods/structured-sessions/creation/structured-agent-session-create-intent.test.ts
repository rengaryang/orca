import { expect, it } from 'vitest'
import { computeAgentSessionPayloadFingerprint } from '../../../../../../shared/agent-session/lifecycle/operations/agent-session-mutation-envelope'
import { structuredAgentSessionCreateIntentFingerprint } from './structured-agent-session-create-intent'

it('keeps trusted Bot intent stable across defaults without changing ordinary create identity', () => {
  const base = {
    envelope: {
      sessionId: 'session',
      clientOperationId: 'op',
      expectedRuntimeFence: null,
      payloadFingerprint: ''
    },
    worktree: 'id:workspace',
    agent: 'codex',
    options: { model: 'old' }
  }
  const intentFingerprint = computeAgentSessionPayloadFingerprint({
    method: 'bots.session.start',
    sessionId: 'session',
    fields: { botId: 'bot', message: 'hello' }
  })
  expect(structuredAgentSessionCreateIntentFingerprint({ ...base, intentFingerprint })).toBe(
    intentFingerprint
  )
  expect(
    structuredAgentSessionCreateIntentFingerprint({
      ...base,
      options: { model: 'new' },
      intentFingerprint
    })
  ).toBe(intentFingerprint)
  expect(structuredAgentSessionCreateIntentFingerprint(base)).toBe(
    computeAgentSessionPayloadFingerprint({
      method: 'agentSession.create',
      sessionId: 'session',
      fields: { worktree: 'id:workspace', agent: 'codex', options: { model: 'old' } }
    })
  )
  expect(() =>
    structuredAgentSessionCreateIntentFingerprint({ ...base, intentFingerprint: 'untrusted' })
  ).toThrow('invalid_create_intent_fingerprint')
})
