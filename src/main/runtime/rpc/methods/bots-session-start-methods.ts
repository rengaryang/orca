import { defineMethod } from '../core'
import { SHARE_BY_BOT } from '../../../../shared/bots/bot-share-rpc-methods'
import {
  BotSessionStart,
  BotSessionStartMessageQuery
} from '../../../../shared/rpc-contract/bots-params'
import { startBotSession, botOnAgent } from '../../../bots/bot-chat-session'
import { showBotSessionTab } from '../../../bots/bot-session-tab-show'
import { openEmptyBotChat, runtimeBotChatTreeHost } from '../../../bots/bot-chat-tree-host'
import { hostOffersNewChatAgent } from './bots-agent-choices'
import { OWNER_ACTS_FOR } from '../../../../shared/bots/bot-acts-for'
import { botShareScopeOf, emptyChatReusableBy } from '../../../bots/team-share/bot-share-chats'
import { startBotShareSession } from '../../../bots/team-share/bot-share-session-start'
import { startBotMessageSession, queryBotMessageSession } from './bots-session-start'

export const BOT_SESSION_START_METHODS = [
  defineMethod({
    name: 'bots.session.start.message.query',
    permission: 'workspace',
    share: SHARE_BY_BOT,
    params: BotSessionStartMessageQuery,
    handler: queryBotMessageSession
  }),
  defineMethod({
    // A new conversation beside the Chat, started the way the bot's thread sessions are.
    name: 'bots.session.start',
    permission: 'workspace',
    share: SHARE_BY_BOT,
    params: BotSessionStart,
    handler: async (params, context) => {
      if (params.message) {
        return startBotMessageSession(params, context)
      }
      const { runtime } = context
      runtime.bots.assertEnabled()
      const bot = runtime.bots.list().find((entry) => entry.id === params.botId)
      if (!bot) {
        throw new Error('bot_not_found')
      }
      const onAgent = botOnAgent(bot, params.agent)
      const share = botShareScopeOf(context)
      if (share) {
        // A teammate picks from the agents the owner's + menu offers, and no other.
        if (
          onAgent.agent !== bot.agent &&
          !(await hostOffersNewChatAgent(runtime, onAgent.agent))
        ) {
          throw new Error('agent_not_offered')
        }
        return { sessionId: await startBotShareSession(runtime, onAgent, share, params.newChatId) }
      }
      // Like a blank page: an empty chat already open is the new chat, not one more.
      const empty = await openEmptyBotChat(
        runtimeBotChatTreeHost(runtime),
        onAgent,
        emptyChatReusableBy(runtime, null)
      ).catch((error: unknown) => {
        console.error('[bots] failed to look for an empty chat to reuse:', error)
        return null
      })
      // The owner's own chat, as Home Chat is: recorded so a /clear never leaves it unattributed.
      const actsFor = { actsFor: [...OWNER_ACTS_FOR] }
      if (empty === null) {
        return { sessionId: await startBotSession(runtime, onAgent, { actsFor }) }
      }
      await showBotSessionTab(runtime, onAgent, empty).catch((error: unknown) =>
        console.error('[bots] reused chat tab was not opened:', error)
      )
      return { sessionId: empty }
    }
  })
]
