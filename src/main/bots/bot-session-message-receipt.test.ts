import { afterEach, describe, expect, it } from 'vitest'
import {
  createRestTestRig,
  type RestTestRig
} from '../native-chat/agent-session-wire/host/testing/structured-agent-session-rest-test-rig.test-fixture'
import {
  createTestParams,
  CREATE_TEST_CALLER
} from '../native-chat/agent-session-wire/host/testing/structured-agent-session-create.test-fixture'
import { botSessionMessageReceipt } from './bot-session-message-receipt'

let rig: RestTestRig | undefined
afterEach(async () => {
  await rig?.dispose()
  rig = undefined
})
const first = {
  clientMessageId: 'first-message',
  body: {
    kind: 'message' as const,
    role: 'user' as const,
    blocks: [{ type: 'text' as const, text: 'hello' }]
  }
}

describe('durable Bot opening-message admission', () => {
  it('replays lost responses, concurrent repeats and restarts without another submission', async () => {
    rig = await createRestTestRig()
    const params = createTestParams(first)
    const identity = {
      sessionId: params.envelope.sessionId,
      clientOperationId: params.envelope.clientOperationId,
      clientMessageId: first.clientMessageId,
      callerKey: CREATE_TEST_CALLER.callerKey,
      fingerprint: params.envelope.payloadFingerprint
    }
    await Promise.all([
      rig.host.create(CREATE_TEST_CALLER, params, { firstMessage: first }),
      rig.host.create(CREATE_TEST_CALLER, params, { firstMessage: first })
    ])
    expect(await botSessionMessageReceipt(rig.host, identity)).toEqual({
      sessionId: identity.sessionId,
      messageOutcome: 'accepted'
    })
    const before = await (
      await rig.host.journalReads(identity.sessionId)
    ).submission(first.clientMessageId)
    await rig.restart()
    await rig.host.create(CREATE_TEST_CALLER, params, { firstMessage: first })
    expect(await botSessionMessageReceipt(rig.host, identity)).toEqual({
      sessionId: identity.sessionId,
      messageOutcome: 'accepted'
    })
    const after = await (
      await rig.host.journalReads(identity.sessionId)
    ).submission(first.clientMessageId)
    expect(after?.submittedSequence).toEqual(before?.submittedSequence)
    const changed = {
      ...first,
      body: { ...first.body, blocks: [{ type: 'text' as const, text: 'different' }] }
    }
    const conflicting = createTestParams(changed, { envelope: params.envelope })
    const conflict = await rig.host.create(CREATE_TEST_CALLER, conflicting, {
      firstMessage: changed
    })
    expect(conflict.ok).toBe(false)
    if (!conflict.ok) {
      expect(conflict.refusal.code).toBe('agent_session_operation_conflict')
    }
    expect(
      await botSessionMessageReceipt(rig.host, { ...identity, fingerprint: 'different' })
    ).toEqual({
      sessionId: identity.sessionId,
      messageOutcome: 'refused',
      reason: 'operation_payload_mismatch'
    })
  })

  it('answers accepted after send admission even when tab publication fails', async () => {
    rig = await createRestTestRig()
    const params = createTestParams(first)
    const result = await rig.host.create(CREATE_TEST_CALLER, params, {
      firstMessage: first,
      publishTab: async () => {
        throw new Error('publication failed')
      }
    })
    expect(result.ok).toBe(false)
    if (result.ok) {
      throw new Error('expected unconfirmed tab')
    }
    expect(
      await botSessionMessageReceipt(
        rig.host,
        {
          sessionId: params.envelope.sessionId,
          clientOperationId: params.envelope.clientOperationId,
          clientMessageId: first.clientMessageId,
          callerKey: CREATE_TEST_CALLER.callerKey,
          fingerprint: params.envelope.payloadFingerprint
        },
        result.refusal
      )
    ).toEqual({ sessionId: params.envelope.sessionId, messageOutcome: 'accepted' })
  })

  it('refuses proven pre-admission failure but keeps missing evidence unknown', async () => {
    rig = await createRestTestRig()
    const params = createTestParams(first)
    const identity = {
      sessionId: params.envelope.sessionId,
      clientOperationId: params.envelope.clientOperationId,
      clientMessageId: first.clientMessageId,
      callerKey: CREATE_TEST_CALLER.callerKey,
      fingerprint: params.envelope.payloadFingerprint
    }
    expect(
      await botSessionMessageReceipt(rig.host, identity, {
        code: 'structured_agent_session_unsupported',
        message: 'Unsupported host'
      })
    ).toEqual({
      sessionId: identity.sessionId,
      messageOutcome: 'refused',
      reason: 'structured_agent_session_unsupported'
    })
    expect(await botSessionMessageReceipt(rig.host, identity)).toEqual({
      sessionId: identity.sessionId,
      messageOutcome: 'unknown',
      reason: 'admission_unconfirmed'
    })
  })
})
