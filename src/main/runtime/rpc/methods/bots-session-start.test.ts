import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  authorityProfile,
  openAuthorityRuntime,
  physicalReload,
  root
} from '../../agent-session/lifecycle/structured-agent-session-tab-authority.test-support'
import { makeTestBot } from '../../../bots/bot.test-fixture'
import { startBotMessageSession, queryBotMessageSession } from './bots-session-start'
import { BotSessionStart } from '../../../../shared/rpc-contract/bots-params'
import { mintAgentSessionOperationId } from '../../orchestration/mailbox/structured-pointer/structured-pointer-operation-id'
import { join } from 'node:path'

const NOW = 1_800_000_000_000

afterEach(() => {
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

// Authority fixture installs only a missing provider executable; first-message custody starts no real provider.
describe('Bot RPC durable message consumers', () => {
  it('keeps the owner receipt across lost response, settings change, publication failure and reload', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    const profile = await authorityProfile([])
    vi.stubEnv('ORCA_USER_DATA_PATH', join(root, 'user-data'))
    vi.stubEnv('CODEX_HOME', join(root, 'codex-home'))
    let rig = await openAuthorityRuntime(profile)
    const bot = makeTestBot({ folderWorkspaceId: rig.folderId, agent: 'codex' })
    vi.spyOn(rig.runtime.bots, 'list').mockImplementation(() => [bot])
    vi.spyOn(rig.runtime.bots, 'enabled').mockReturnValue(true)
    vi.spyOn(rig.runtime, 'publishStructuredAgentSessionTab').mockRejectedValue(
      new Error('tab lost')
    )
    const params = BotSessionStart.parse({
      botId: bot.id,
      messageStart: {
        sessionId: 'bot-message-chat',
        clientOperationId: mintAgentSessionOperationId(NOW)
      },
      message: {
        clientMessageId: 'bot-first',
        body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text: 'hello' }] }
      }
    })
    const result = await startBotMessageSession(params, { runtime: rig.runtime })
    expect(result).toEqual({ sessionId: 'bot-message-chat', messageOutcome: 'accepted' })
    const before = await (await rig.host.journalReads(result.sessionId)).submission('bot-first')
    bot.permissionMode = 'full-access'
    expect(await startBotMessageSession(params, { runtime: rig.runtime })).toEqual(result)
    rig = await physicalReload(rig, { restore: false })
    vi.spyOn(rig.runtime.bots, 'list').mockImplementation(() => [bot])
    vi.spyOn(rig.runtime.bots, 'enabled').mockReturnValue(true)
    const cursor = await (await rig.host.journalReads(result.sessionId)).cursor()
    expect(await queryBotMessageSession(params, { runtime: rig.runtime })).toEqual(result)
    expect(await (await rig.host.journalReads(result.sessionId)).cursor()).toEqual(cursor)
    expect(await startBotMessageSession(params, { runtime: rig.runtime })).toEqual(result)
    const after = await (await rig.host.journalReads(result.sessionId)).submission('bot-first')
    expect(after?.submittedSequence).toBe(before?.submittedSequence)
    const altered = BotSessionStart.parse({
      ...params,
      message: {
        ...params.message,
        body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text: 'changed' }] }
      }
    })
    expect(await startBotMessageSession(altered, { runtime: rig.runtime })).toEqual({
      sessionId: result.sessionId,
      messageOutcome: 'refused',
      reason: 'operation_payload_mismatch'
    })
    expect(await queryBotMessageSession(altered, { runtime: rig.runtime })).toEqual({
      sessionId: result.sessionId,
      messageOutcome: 'refused',
      reason: 'operation_payload_mismatch'
    })
    const missing = BotSessionStart.parse({
      ...params,
      messageStart: {
        sessionId: 'missing-chat',
        clientOperationId: mintAgentSessionOperationId(NOW)
      },
      message: { ...params.message, clientMessageId: 'missing-message' }
    })
    expect(await queryBotMessageSession(missing, { runtime: rig.runtime })).toEqual({
      sessionId: 'missing-chat',
      messageOutcome: 'unknown'
    })
    expect(
      await queryBotMessageSession(params, {
        runtime: rig.runtime,
        callerScope: {
          kind: 'bot-share',
          botId: 'another-bot',
          accountId: 'intruder',
          workspaceTier: true
        }
      })
    ).toEqual({ sessionId: result.sessionId, messageOutcome: 'unknown' })
    bot.shares = [
      {
        kind: 'account',
        shareId: 'share',
        accountId: 'teammate',
        name: 'Teammate',
        email: 'teammate@example.com',
        addedAt: 1
      }
    ]
    const teammate = {
      kind: 'bot-share' as const,
      botId: bot.id,
      accountId: 'teammate',
      workspaceTier: true as const
    }
    const teammateParams = BotSessionStart.parse({
      ...params,
      messageStart: {
        sessionId: 'teammate-chat',
        clientOperationId: mintAgentSessionOperationId(NOW)
      },
      message: { ...params.message, clientMessageId: 'teammate-first' }
    })
    const teammateResult = await startBotMessageSession(teammateParams, {
      runtime: rig.runtime,
      callerScope: teammate
    })
    expect(teammateResult).toEqual({ sessionId: 'teammate-chat', messageOutcome: 'accepted' })
    const teammateCursor = await (await rig.host.journalReads('teammate-chat')).cursor()
    expect(
      await queryBotMessageSession(teammateParams, { runtime: rig.runtime, callerScope: teammate })
    ).toEqual(teammateResult)
    expect(await queryBotMessageSession(teammateParams, { runtime: rig.runtime })).toEqual({
      sessionId: 'teammate-chat',
      messageOutcome: 'unknown'
    })
    expect(
      await queryBotMessageSession(teammateParams, {
        runtime: rig.runtime,
        callerScope: { ...teammate, accountId: 'nonmember' }
      })
    ).toEqual({ sessionId: 'teammate-chat', messageOutcome: 'unknown' })
    expect(await (await rig.host.journalReads('teammate-chat')).cursor()).toEqual(teammateCursor)
  })
})
