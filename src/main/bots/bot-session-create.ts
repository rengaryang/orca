import { randomUUID } from 'node:crypto'
import { opensHostTab } from '../../shared/bots/bot-acts-for'
import { actsForTabPerson } from './team-share/teammate-rules'
import type { BotSessionStart } from './bot-session-start'
import {
  AGENT_CHAT_PERMISSION_MODE_OPTION_ID,
  newChatPermissionMode
} from '../../shared/agent-launch/permissions/agent-chat-permission-mode'
import type { Bot } from '../../shared/bot-types'
import { folderWorkspaceKey } from '../../shared/workspace/identity/workspace-scope'
import { botStructuredHost } from './bot-structured-host'
import { botMessageBody } from './bot-chat-delivery'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { mintAgentSessionOperationId } from '../runtime/orchestration/mailbox/structured-pointer/structured-pointer-operation-id'
import { createStructuredAgentSessionForWorktree } from '../runtime/rpc/methods/structured-sessions/creation/structured-agent-session-create'
import { createBackgroundStructuredAgentSession } from '../runtime/rpc/methods/structured-agent-session-create-background'
import { botStartOptions } from './bot-start-options'
import { BotSessionRefusedError } from './bot-session-refused-error'
import { supportedStructuredSeedOptions } from '../runtime/agent-session/installation/structured-agent-runtime-metadata'
import type { BotSessionStartMessageOutcome } from '../../shared/bots/bot-session-start-message'
import { botSessionMessageReceipt } from './bot-session-message-receipt'
import { structuredAgentSessionCreateIntentFingerprint } from '../runtime/rpc/methods/structured-sessions/creation/structured-agent-session-create-intent'
import type {
  AgentSessionAttachResult,
  AgentSessionMutationResult
} from '../../shared/agent-session/agent-session-wire'
import { botSessionMessageIntent } from './bot-session-message-intent'
/** The selector native chat resolves a bot's home folder workspace by. */
export function botWorkspaceSelector(bot: Pick<Bot, 'folderWorkspaceId'>): string {
  return `id:${folderWorkspaceKey(bot.folderWorkspaceId)}`
}
/** A new native chat in the bot's home, through native chat's own create, on the bot's agent (and its
 *  model, options and permission override, if any); the launch adds the preamble. With `message`, that message starts it,
 *  under the caller's id so its turn can be found. A `background` one (a thread's or a run's) gets no
 *  tab; it waits in the bot's Activity. Nor does one a teammate started (`opensHostTab`). */
export function startBotSession(
  runtime: OrcaRuntimeService,
  bot: Bot,
  input: BotSessionStart & { messageStart: NonNullable<BotSessionStart['messageStart']> }
): Promise<BotSessionStartMessageOutcome>
export function startBotSession(
  runtime: OrcaRuntimeService,
  bot: Bot,
  input: BotSessionStart
): Promise<string>
export async function startBotSession(
  runtime: OrcaRuntimeService,
  bot: Bot,
  input: BotSessionStart
): Promise<string | BotSessionStartMessageOutcome> {
  const sessionId = input.sessionId ?? randomUUID()
  const intentFingerprint =
    input.messageStart && input.message ? botSessionMessageIntent(bot, sessionId, input) : undefined
  if (input.messageStart && input.message && intentFingerprint) {
    const installed = await botStructuredHost(runtime)()
    const receipt = await installed.deps.store.readCommandReceipt(
      { kind: 'global' },
      input.message.clientMessageId
    )
    if (
      installed.deps.store.getOperationRow(
        input.messageStart.callerKey,
        input.messageStart.clientOperationId
      ) ||
      receipt.verdict !== 'absent'
    ) {
      return botSessionMessageReceipt(installed, {
        sessionId,
        ...input.messageStart,
        clientMessageId: input.message.clientMessageId,
        fingerprint: intentFingerprint
      })
    }
    if (installed.deps.store.getConversation(sessionId)) {
      return { sessionId, messageOutcome: 'refused', reason: 'session_already_exists' }
    }
  }
  if (input.actsFor && !runtime.getOrchestrationDb().getBotConversationActsFor(sessionId)) {
    runtime.getOrchestrationDb().recordBotConversationActsFor(sessionId, input.actsFor)
  }
  const permissionMode = bot.permissionMode && newChatPermissionMode(bot.agent, bot.permissionMode)
  // A model the agent no longer lists still goes through: the agent's own failure names it, as for any chat.
  const settings = () => runtime.requireStore().getSettings()
  const saved = botStartOptions(settings, bot, input.background === true)
  const launch = supportedStructuredSeedOptions(bot.agent, saved)
  const dropped = Object.keys(saved).filter((key) => !(key in launch))
  if (dropped.length) {
    console.warn(
      `[bots] ${bot.agent} no longer offers ${dropped.join(', ')}; starting without them`
    )
  }
  const options = {
    ...launch,
    ...(permissionMode ? { [AGENT_CHAT_PERMISSION_MODE_OPTION_ID]: permissionMode } : {})
  }
  const host = botStructuredHost(runtime, input.refuseDuringShutdown)
  // A chat the owner made in a teammate's workspace is listed there, as theirs are: no host tab.
  const create =
    input.background ||
    input.actsFor?.listHolder !== undefined ||
    !opensHostTab(input.actsFor?.actsFor)
      ? createBackgroundStructuredAgentSession
      : createStructuredAgentSessionForWorktree
  const createArgs = {
    runtime,
    ensureHost: host,
    caller: { callerKey: input.messageStart?.callerKey ?? `bot:${bot.id}` },
    envelope: {
      sessionId,
      clientOperationId:
        input.messageStart?.clientOperationId ?? mintAgentSessionOperationId(Date.now()),
      expectedRuntimeFence: null,
      payloadFingerprint: ''
    },
    worktree: botWorkspaceSelector(bot),
    agent: bot.agent,
    // Whom it acts for names its tab's person; background work has none.
    person: input.background ? ('no-one' as const) : actsForTabPerson(bot, input.actsFor.actsFor),
    // A picked model replaces the default selection, so a default effort for another model never rides along.
    // Background work always replaces it: the chat defaults hold the owner's last pick in any chat.
    ...(launch.model || input.background
      ? { optionsMode: 'replace-model-selection' as const }
      : {}),
    ...(Object.keys(options).length || input.background ? { options } : {}),
    ...(input.message
      ? {
          firstMessage: {
            clientMessageId: input.message.clientMessageId,
            body:
              'body' in input.message
                ? input.message.body
                : botMessageBody(input.message.text, input.message.run)
          }
        }
      : {}),
    ...(intentFingerprint ? { intentFingerprint } : {}),
    userConversationName: input.userConversationName,
    beforeFirstMessage: input.beforeFirstMessage,
    beforeDelivery: input.beforeDelivery,
    atRest: true as const,
    activate: false
  }
  let created: AgentSessionMutationResult<AgentSessionAttachResult>
  try {
    created = await create(createArgs)
  } catch (error) {
    if (!input.messageStart || !input.message) {
      throw error
    }
    return botSessionMessageReceipt(await host(), {
      sessionId,
      ...input.messageStart,
      clientMessageId: input.message.clientMessageId,
      fingerprint: structuredAgentSessionCreateIntentFingerprint(createArgs)
    })
  }
  if (input.messageStart && input.message) {
    return botSessionMessageReceipt(
      await host(),
      {
        sessionId,
        ...input.messageStart,
        clientMessageId: input.message.clientMessageId,
        fingerprint: structuredAgentSessionCreateIntentFingerprint(createArgs)
      },
      created.ok ? undefined : created.refusal
    )
  }
  // An at-rest chat whose tab was unconfirmed still exists, and showing it publishes the tab again;
  // a first message would stay undelivered, so that start fails.
  if (!created.ok && (input.message || !(await host()).deps.store.getConversation(sessionId))) {
    throw new BotSessionRefusedError(bot.agent, created.refusal)
  }
  return sessionId
}
