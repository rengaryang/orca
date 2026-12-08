// `bots.agentChoices`: the agents this host's New bot offers and the one it picks first, and those its
// + menu offers for a new chat, for a client that can't read this host's agent menu itself (a phone, a
// teammate's Orca). Same rows, filters and pick as the desktop's, from this host's own facts.
import type { AgentSessionAgentAvailability } from '../../../../shared/agent-session/agent-discovery/agent-session-agent-availability'
import type { ChatUnavailableReason } from '../../../../shared/agent-launch/picker/agent-launch-picker-rows'
import { filterEnabledTuiAgents } from '../../../../shared/agent-launch/catalog/tui-agent-selection'
import { isTuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent-config'
import { readInstalledAgentsOnHost } from './preflight/installed-agents'
import { HOST_DEFAULT_AGENT_DETECTION } from '../../../preflight/workspace-agent-detection'
import { defineMethod, InvalidArgumentError } from '../core'
import type { BotNewChatAgent } from '../../../../shared/bots/bot-agent-choices'
import type { BotAgent } from '../../../../shared/bot-types'
import { SHARE_SCOPED } from '../../../../shared/bots/bot-share-rpc-methods'
import { botShareScopedView } from '../../../bots/team-share/bot-share-scoped-view'
import { BotAgentChoices } from '../../../../shared/rpc-contract/bots-lifecycle-params'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { getActivePolicyRefreshState } from '../../../orca-profiles/cloud-auth/active-team-capabilities'

// The first health snapshot probes every agent; past this the answer goes out without it.
const AVAILABILITY_WAIT_MS = 10_000

function availabilitySnapshot(
  runtime: OrcaRuntimeService
): Promise<ReadonlyMap<string, AgentSessionAgentAvailability> | null> {
  return new Promise((resolve) => {
    let release: (() => void) | null = null
    let done = false
    const settle = (agents: ReadonlyMap<string, AgentSessionAgentAvailability> | null) => {
      if (done) {
        return
      }
      done = true
      clearTimeout(timer)
      release?.()
      resolve(agents)
    }
    const timer = setTimeout(() => settle(null), AVAILABILITY_WAIT_MS)
    release = runtime.subscribeStructuredAgentAvailability((agents) =>
      settle(new Map(agents.map((entry) => [entry.agent, entry])))
    )
    // A snapshot already taken answers inside subscribe, before `release` was assigned.
    if (done) {
      release()
    }
  })
}

export type HostBotAgentChoices = {
  agents: BotAgent[]
  defaultAgent: BotAgent | undefined
  newChatAgents: BotNewChatAgent[]
  unavailable: Partial<Record<BotAgent, ChatUnavailableReason | 'off'>>
}

export async function hostBotAgentChoices(
  runtime: OrcaRuntimeService
): Promise<HostBotAgentChoices> {
  const [inventory, roster] = await Promise.all([
    readInstalledAgentsOnHost(runtime, HOST_DEFAULT_AGENT_DETECTION),
    availabilitySnapshot(runtime)
  ])
  const agents = filterEnabledTuiAgents(
    inventory.agents.filter(isTuiAgent),
    inventory.settings.disabledTuiAgents
  )
  const unavailable: Partial<Record<BotAgent, ChatUnavailableReason>> = {}
  for (const agent of agents) {
    const published = roster?.get(agent)
    if (!published) {
      unavailable[agent] = roster ? 'provider-contract' : 'check-failed'
    } else if (published.state === 'refused') {
      unavailable[agent] =
        published.reason === 'windows'
          ? 'windows'
          : published.reason === 'too-old'
            ? 'too-old'
            : 'not-on-host'
    } else if (
      published.state !== 'available' ||
      published.chatProgram === 'missing' ||
      published.chatProgram === 'installable'
    ) {
      unavailable[agent] = published.state === 'unknown' ? 'check-failed' : 'not-installed'
    }
  }
  const runnable = agents.filter((agent) => !unavailable[agent])
  return {
    agents,
    defaultAgent:
      runnable.find((agent) => agent === inventory.settings.defaultTuiAgent) ?? runnable[0],
    newChatAgents: agents.map((agent) => ({
      agent,
      ...(unavailable[agent] ? { unavailable: unavailable[agent] } : {})
    })),
    unavailable
  }
}

export async function assertHostBotAgent(
  runtime: OrcaRuntimeService,
  requested?: BotAgent
): Promise<BotAgent> {
  const choices = await hostBotAgentChoices(runtime)
  const agent = requested ?? choices.defaultAgent
  if (!agent || !choices.agents.includes(agent) || choices.unavailable[agent]) {
    throw new InvalidArgumentError(
      `This host cannot create a bot on ${agent ?? 'any installed agent'}: ${agent ? (choices.unavailable[agent] ?? 'not-installed') : 'no runnable native-chat provider'}.`
    )
  }
  return agent
}

/** Whether this host's + menu offers a new chat on `agent` that can start: the one list a teammate's
 *  pick is held to. */
export async function hostOffersNewChatAgent(
  runtime: OrcaRuntimeService,
  agent: BotAgent
): Promise<boolean> {
  const { newChatAgents } = await hostBotAgentChoices(runtime)
  return newChatAgents.some((entry) => entry.agent === agent && !entry.unavailable)
}

export const BOT_AGENT_CHOICES_METHOD = defineMethod({
  name: 'bots.agentChoices',
  permission: 'workspace',
  share: SHARE_SCOPED,
  params: BotAgentChoices,
  handler: async ({ proposedName }, context) => {
    const share = botShareScopedView(context)?.['bots.agentChoices']
    if (share) {
      return share(await hostBotAgentChoices(context.runtime))
    }
    const { runtime } = context
    if (proposedName === undefined) {
      return hostBotAgentChoices(runtime)
    }
    const wanted = proposedName.toLowerCase()
    const offer = {
      botsEnabled: runtime.bots.enabled(),
      nameTaken: runtime.bots.list().some((bot) => bot.name.toLowerCase() === wanted),
      accountReady: getActivePolicyRefreshState() !== undefined
    }
    if (!offer.botsEnabled || offer.nameTaken || !offer.accountReady) {
      return { agents: [], offer }
    }
    return { ...(await hostBotAgentChoices(runtime)), offer }
  }
})
