import type { BotSessionStartParams } from '../../../../shared/rpc-contract/bots-params'
import type { BotSessionStartMessageOutcome } from '../../../../shared/bots/bot-session-start-message'
import { OWNER_ACTS_FOR } from '../../../../shared/bots/bot-acts-for'
import { botOnAgent, startBotSession } from '../../../bots/bot-chat-session'
import { botShareScopeOf } from '../../../bots/team-share/bot-share-chats'
import { startBotShareMessageSession } from '../../../bots/team-share/bot-share-session-start'
import { hostOffersNewChatAgent } from './bots-agent-choices'
import type { RpcContext } from '../core'
import { runKeyedSerializedOperation } from '../../../../shared/concurrency/keyed-serialized-operations'
import { botShareMessageStartInput } from '../../../bots/team-share/bot-share-session-start'
import { botSessionMessageIntent } from '../../../bots/bot-session-message-intent'
import { botSessionMessageReceipt } from '../../../bots/bot-session-message-receipt'
import { getStructuredAgentSessionHost } from '../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { botShareUsable } from '../../../../shared/bots/bot-team-shares'

const messageStarts = new Map<string, Promise<void>>()

export function startBotMessageSession(
  params: BotSessionStartParams,
  context: RpcContext
): Promise<BotSessionStartMessageOutcome> {
  if (!params.messageStart) {
    throw new Error('message_start_required')
  }
  return runKeyedSerializedOperation(messageStarts, params.messageStart.sessionId, () =>
    performBotMessageStart(params, context)
  )
}

async function performBotMessageStart(
  params: BotSessionStartParams,
  context: RpcContext
): Promise<BotSessionStartMessageOutcome> {
  const { message, messageStart } = params
  if (!message || !messageStart) {
    throw new Error('message_start_required')
  }
  const refused = (reason: string): BotSessionStartMessageOutcome => ({
    sessionId: messageStart.sessionId,
    messageOutcome: 'refused',
    reason
  })
  const { runtime } = context
  try {
    runtime.bots.assertEnabled()
    const bot = runtime.bots.list().find((entry) => entry.id === params.botId)
    if (!bot) {
      return refused('bot_not_found')
    }
    const onAgent = botOnAgent(bot, params.agent)
    const share = botShareScopeOf(context)
    if (
      share &&
      (share.botId !== bot.id ||
        !bot.shares?.some(
          (entry) =>
            entry.kind === 'account' && entry.accountId === share.accountId && botShareUsable(entry)
        ))
    ) {
      return refused('bot_share_unavailable')
    }
    if (share) {
      if (onAgent.agent !== bot.agent && !(await hostOffersNewChatAgent(runtime, onAgent.agent))) {
        return refused('agent_not_offered')
      }
      return await startBotShareMessageSession(runtime, onAgent, share, { message, messageStart })
    }
    return await startBotSession(runtime, onAgent, {
      actsFor: { actsFor: [...OWNER_ACTS_FOR] },
      sessionId: messageStart.sessionId,
      message,
      messageStart: {
        clientOperationId: messageStart.clientOperationId,
        callerKey: `bot-message:${JSON.stringify([bot.id, 'owner'])}`
      }
    })
  } catch {
    return {
      sessionId: messageStart.sessionId,
      messageOutcome: 'unknown',
      reason: 'admission_unconfirmed'
    }
  }
}

export async function queryBotMessageSession(
  params: BotSessionStartParams,
  context: RpcContext
): Promise<BotSessionStartMessageOutcome> {
  const { message, messageStart } = params
  if (!message || !messageStart) {
    throw new Error('message_start_required')
  }
  const unknown: BotSessionStartMessageOutcome = {
    sessionId: messageStart.sessionId,
    messageOutcome: 'unknown'
  }
  try {
    const bot = context.runtime.bots.list().find((entry) => entry.id === params.botId)
    const host = getStructuredAgentSessionHost()
    if (!bot || !host) {
      return unknown
    }
    const onAgent = botOnAgent(bot, params.agent)
    const share = botShareScopeOf(context)
    if (
      share &&
      (share.botId !== bot.id ||
        !bot.shares?.some(
          (entry) =>
            entry.kind === 'account' && entry.accountId === share.accountId && botShareUsable(entry)
        ))
    ) {
      return unknown
    }
    const input = share
      ? botShareMessageStartInput(onAgent, share, { message, messageStart })
      : {
          actsFor: { actsFor: [...OWNER_ACTS_FOR] },
          sessionId: messageStart.sessionId,
          message,
          messageStart: {
            clientOperationId: messageStart.clientOperationId,
            callerKey: `bot-message:${JSON.stringify([bot.id, 'owner'])}`
          }
        }
    const result = await botSessionMessageReceipt(
      host,
      {
        sessionId: messageStart.sessionId,
        ...input.messageStart,
        clientMessageId: message.clientMessageId,
        fingerprint: botSessionMessageIntent(onAgent, messageStart.sessionId, input)
      },
      undefined,
      true
    )
    return result.messageOutcome === 'unknown' ? unknown : result
  } catch {
    return unknown
  }
}
