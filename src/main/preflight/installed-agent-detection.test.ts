import { afterEach, expect, it, vi } from 'vitest'
import { detectAgentCommandsOnHost } from './agent-command-detection'
import { detectInstalledAgents } from './installed-agent-detection'

vi.mock('./agent-command-detection', () => ({
  detectAgentCommandsOnHost: vi.fn(async () => new Set(['claude', 'codex', 'gemini']))
}))
vi.mock('./managed-agent-detection', () => ({
  readInstalledManagedAgents: vi.fn(async () => [])
}))
vi.mock('./traex-command-identity', () => ({ traeCommandIsTraex: vi.fn(async () => true) }))

const platform = process.platform
afterEach(() => {
  Object.defineProperty(process, 'platform', { value: platform })
  vi.mocked(detectAgentCommandsOnHost).mockClear()
})

const probed = () => vi.mocked(detectAgentCommandsOnHost).mock.calls[0]?.[0]

it("checks one agent by probing only that agent's commands", async () => {
  await expect(detectInstalledAgents(undefined, { onlyTuiAgent: 'codex' })).resolves.toEqual([
    'codex'
  ])
  expect(probed()).toEqual(['codex'])
})

it("checks one agent in a WSL project by probing only that agent's commands in the guest", async () => {
  Object.defineProperty(process, 'platform', { value: 'win32' })
  await expect(
    detectInstalledAgents({ wslDistro: 'Ubuntu' }, { onlyTuiAgent: 'claude' })
  ).resolves.toEqual(['claude'])
  expect(probed()).toEqual(['claude'])
  expect(vi.mocked(detectAgentCommandsOnHost).mock.calls[0]?.[1]).toEqual({
    context: { wslDistro: 'Ubuntu' }
  })
})

it('preserves traex rather than the legacy trae registration when both shims name traex', async () => {
  vi.mocked(detectAgentCommandsOnHost).mockResolvedValueOnce(
    new Set(['traex', 'traecli', 'doubao', 'dbcode'])
  )
  await expect(
    detectInstalledAgents(undefined, { agentCmdOverrides: { trae: 'traex' } })
  ).resolves.toEqual(['doubao', 'dbcode', 'traex'])
})

it('keeps WSL discovery scoped to the guest without consulting native shim identity', async () => {
  vi.mocked(detectAgentCommandsOnHost).mockResolvedValueOnce(new Set(['traex']))
  await expect(detectInstalledAgents({ wslDistro: 'Ubuntu' })).resolves.toEqual(['traex'])
})
