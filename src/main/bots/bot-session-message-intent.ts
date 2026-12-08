import type { Bot } from '../../shared/bot-types'
import type { BotSessionStart } from './bot-session-start'
import { computeAgentSessionPayloadFingerprint } from '../../shared/agent-session/lifecycle/operations/agent-session-mutation-envelope'
import { folderWorkspaceKey } from '../../shared/workspace/identity/workspace-scope'

export function botSessionMessageIntent(
  bot: Bot,
  sessionId: string,
  input: BotSessionStart
): string {
  return computeAgentSessionPayloadFingerprint({
    method: 'bots.session.start',
    sessionId,
    fields: {
      botId: bot.id,
      agent: bot.agent,
      worktree: `id:${folderWorkspaceKey(bot.folderWorkspaceId)}`,
      actsFor: input.actsFor
        ? {
            ...input.actsFor,
            actsFor: input.actsFor.actsFor.map((person) => {
              if (person.kind !== 'person') {
                return person
              }
              const { name: _name, ...identity } = person
              return identity
            })
          }
        : undefined,
      message: input.message,
      messageStart: input.messageStart
    }
  })
}
