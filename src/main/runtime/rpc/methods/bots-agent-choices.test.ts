import { describe, expect, it, vi } from 'vitest'
import { hostBotAgentChoices } from './bots-agent-choices'
import { BOT_CREATE_METHOD } from './bots-create'
import { readInstalledAgentsOnHost } from './preflight/installed-agents'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { botAgentChoices } from '../../../../shared/bots/bot-agent-choices'

vi.mock('./preflight/installed-agents', () => ({ readInstalledAgentsOnHost: vi.fn() }))

const host = (agents: string[]) =>
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: this fixture provides every runtime method read by the inventory function.
  ({
    requireStore: () => ({ getSettings: () => ({}) }),
    subscribeStructuredAgentAvailability: (read: (rows: unknown[]) => void) => {
      read(agents.map((agent) => ({ agent, state: 'available', chatProgram: 'available' })))
      return () => {}
    }
  }) as unknown as OrcaRuntimeService

describe('host-authoritative bot inventory', () => {
  it('lists every installed ID without granting CLI-only providers Bot authority', async () => {
    vi.mocked(readInstalledAgentsOnHost).mockResolvedValue({
      agents: ['traex', 'dbcode', 'doubao', 'omp'],
      settings: { disabledTuiAgents: [], defaultTuiAgent: 'traex' }
    })
    const choices = await hostBotAgentChoices(host(['omp']))
    expect(choices.agents).toEqual(['traex', 'dbcode', 'doubao', 'omp'])
    expect(choices.unavailable).toEqual({
      traex: 'provider-contract',
      dbcode: 'provider-contract',
      doubao: 'provider-contract'
    })
    expect(choices.defaultAgent).toBe('omp')
    const model = {
      state: 'settled' as const,
      rows: choices.agents.map((agent) =>
        choices.unavailable[agent]
          ? { kind: 'chat-unavailable' as const, agent, reason: 'provider-contract' as const }
          : { kind: 'chat' as const, agent }
      ),
      detection: { detectedIds: choices.agents }
    }
    expect(botAgentChoices(model, 'traex', true)).toEqual(['omp'])
  })

  it('uses each host answer independently, including disabled and newly installed IDs', async () => {
    vi.mocked(readInstalledAgentsOnHost)
      .mockResolvedValueOnce({
        agents: ['traex', 'omp'],
        settings: { disabledTuiAgents: [], defaultTuiAgent: 'omp' }
      })
      .mockResolvedValueOnce({
        agents: ['dbcode', 'codex'],
        settings: { disabledTuiAgents: ['dbcode'], defaultTuiAgent: 'codex' }
      })
    expect((await hostBotAgentChoices(host(['omp']))).agents).toEqual(['traex', 'omp'])
    expect((await hostBotAgentChoices(host(['codex']))).agents).toEqual(['codex'])
  })

  it('rejects an API bypass before allocating a Bot home', async () => {
    vi.mocked(readInstalledAgentsOnHost).mockResolvedValue({
      agents: ['traex'],
      settings: { disabledTuiAgents: [], defaultTuiAgent: 'traex' }
    })
    const runtime = host([])
    const create = vi.fn()
    Object.assign(runtime, { bots: { assertEnabled: () => {}, create } })
    await expect(
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: owner admission reads only runtime and the absent caller in this refusal path.
      BOT_CREATE_METHOD.handler!({ name: 'Custom', agent: 'traex' }, { runtime } as never)
    ).rejects.toThrow('provider-contract')
    expect(create).not.toHaveBeenCalled()
  })

  it('never grants authority from an unknown availability snapshot', async () => {
    vi.mocked(readInstalledAgentsOnHost).mockResolvedValue({
      agents: ['omp'],
      settings: { disabledTuiAgents: [], defaultTuiAgent: 'omp' }
    })
    const runtime = host([])
    Object.assign(runtime, {
      subscribeStructuredAgentAvailability: (read: (rows: unknown[]) => void) => {
        read([{ agent: 'omp', state: 'unknown', chatProgram: 'available' }])
        return () => {}
      }
    })
    const choices = await hostBotAgentChoices(runtime)
    expect(choices.unavailable).toEqual({ omp: 'check-failed' })
    expect(choices.defaultAgent).toBeUndefined()
  })
})
