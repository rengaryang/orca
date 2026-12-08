import { useEffect, useMemo, useState } from 'react'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type {
  ChatUnavailableReason,
  NewTabAgentMenuRow
} from '../../../../shared/agent-launch/picker/agent-launch-picker-rows'
import { botHostTarget } from '@/lib/bot-hosts'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import type { AgentDetectionTarget } from '@/lib/agent-session/launch/inventory/useDetectedAgents'
import type { BotAgent } from '../../../../shared/bot-types'
import { useAgentMenuObservation } from '../agent/launch-menu/use-new-tab-agent-menu-rows'
import type {
  AgentMenuRowsTarget,
  NewTabAgentMenuModel
} from '../agent/launch-menu/new-tab-agent-menu-model'
import { botAgentChoices } from '../../../../shared/bots/bot-agent-choices'

export type BotAgentMenu = {
  model: NewTabAgentMenuModel
  choices: BotAgent[]
  /** The execution host's first runnable agent, never a CLI-only default. */
  defaultAgent: BotAgent | undefined
}

/** The host's agent menu, for the bot agent picker, and the agents a bot can be set to there. */
export function useBotAgentMenu(
  hostId: ExecutionHostId,
  open: boolean,
  current?: BotAgent,
  installedOnly = false
): BotAgentMenu {
  // A bot lives in a folder workspace on its host.
  const home = useMemo<AgentMenuRowsTarget>(
    () => ({ workspace: { kind: 'folder', executionHostId: hostId } }),
    [hostId]
  )
  const detection = useMemo<AgentDetectionTarget>(() => {
    const target = botHostTarget(hostId)
    return target.kind === 'environment'
      ? { kind: 'runtime', environmentId: target.environmentId }
      : target
  }, [hostId])
  const { model } = useAgentMenuObservation(home, open, detection)
  const contextKey = model.state === 'settled' ? model.pickerContext?.key : undefined
  const [answer, setAnswer] = useState<{
    hostId: ExecutionHostId
    contextKey: string | undefined
    agents: BotAgent[]
    defaultAgent?: BotAgent
    unavailable: Partial<Record<BotAgent, ChatUnavailableReason | 'off'>>
  }>()
  useEffect(() => {
    if (!open || model.state !== 'settled') {
      return
    }
    let active = true
    callRuntimeRpc<Omit<NonNullable<typeof answer>, 'hostId' | 'contextKey'>>(
      botHostTarget(hostId),
      'bots.agentChoices'
    ).then(
      (value) => {
        if (active) {
          setAnswer({ ...value, hostId, contextKey })
        }
      },
      () => {
        if (active) {
          setAnswer(undefined)
        }
      }
    )
    return () => {
      active = false
    }
  }, [hostId, open, contextKey, model.state])
  const own = answer?.hostId === hostId && answer.contextKey === contextKey ? answer : undefined
  const authoritative: NewTabAgentMenuModel =
    model.state === 'settled' && own
      ? {
          ...model,
          rows: own.agents.flatMap<NewTabAgentMenuRow>((agent) =>
            own.unavailable[agent]
              ? [
                  { kind: 'terminal' as const, agent },
                  {
                    kind: 'chat-unavailable' as const,
                    agent,
                    reason:
                      own.unavailable[agent] === 'off'
                        ? ('not-on-host' as const)
                        : own.unavailable[agent]!
                  }
                ]
              : [{ kind: 'chat' as const, agent }]
          ),
          detection: { ...model.detection, detectedIds: own.agents }
        }
      : { state: 'loading', placeholderCount: 3 }
  return {
    model: authoritative,
    choices: botAgentChoices(authoritative, current, installedOnly),
    defaultAgent: own?.defaultAgent
  }
}

/** The agents a bot can be set to on the host; see `botAgentChoices`. */
export function useBotAgentChoices(
  hostId: ExecutionHostId,
  open: boolean,
  current?: BotAgent
): BotAgent[] {
  return useBotAgentMenu(hostId, open, current).choices
}

/** New bot offers only agents installed on its execution host. */
export function useNewBotAgentMenu(hostId: ExecutionHostId, open: boolean): BotAgentMenu {
  return useBotAgentMenu(hostId, open, undefined, true)
}
