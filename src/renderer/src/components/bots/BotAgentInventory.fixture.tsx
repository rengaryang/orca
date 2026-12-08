import { useState } from 'react'
import { defineFixture } from '../../component-fixtures/component-fixture'
import { AgentLaunchPicker } from '../agent/AgentLaunchPicker'
import type { AgentPickerEntry } from '../../../../shared/agent-launch/picker/agent-launch-picker'

const agents = ['omp', 'traex', 'dbcode', 'doubao'] as const
const entries: AgentPickerEntry[] = agents.map((agent) => ({
  agent,
  label:
    agent === 'traex'
      ? 'TraeX'
      : agent === 'dbcode'
        ? 'DBCode'
        : agent === 'doubao'
          ? 'Doubao'
          : 'OMP',
  rows:
    agent === 'omp'
      ? [{ kind: 'chat', agent }]
      : [
          { kind: 'terminal', agent },
          { kind: 'chat-unavailable', agent, reason: 'provider-contract' }
        ],
  surfaces: agent === 'omp' ? ['chat'] : [],
  description: agent === 'omp' ? undefined : 'Provider chat contract not verified',
  defaultSurface: 'chat',
  terminal: {},
  structured: {},
  catalog: { origin: 'unknown' }
}))

function Picker() {
  const [agent, setAgent] = useState<AgentPickerEntry['agent']>('omp')
  return (
    <AgentLaunchPicker
      model={{
        state: 'settled',
        rows: entries.flatMap((entry) => entry.rows),
        detection: {
          detectedIds: [...agents],
          isLoading: false,
          isRefreshing: false,
          detectionFailed: false,
          needsServerUpdate: false,
          refresh: async () => [...agents]
        }
      }}
      entries={entries}
      agent={agent}
      onPick={setAgent}
      setupDisabled
    />
  )
}

export const installedProviders = defineFixture({
  width: 600,
  render: () => <Picker />,
  interact: async (frame) => {
    const button = frame.querySelector<HTMLButtonElement>('button')
    button?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))
    const { promise, resolve } = Promise.withResolvers<void>()
    setTimeout(resolve, 200)
    await promise
  }
})
