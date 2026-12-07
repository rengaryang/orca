import { expect, it } from 'vitest'
import captures from '../fixtures/local-cli-initialize-probes.json'
import { AcpScriptedAgent } from '../process/testing/acp-scripted-agent.test-support'
import { AcpSessionRuntime } from './acp-session-runtime'

const recorded = captures.providers.find((provider) => provider.agent === 'trae')!.initialize!

it('retains the captured Trae session extensions without inventing session options', async () => {
  const agent = new AcpScriptedAgent()
  const runtime = new AcpSessionRuntime(agent.stdout, agent.stdin)
  agent.on('initialize', (request) => agent.reply(request, recorded.result))
  try {
    const initialized = await runtime.initialize()
    expect(initialized.agentCapabilities?.sessionCapabilities).toEqual({
      list: {},
      additionalDirectories: {},
      systemPrompt: {},
      fork: {},
      resume: {},
      close: {}
    })
    expect(initialized.agentCapabilities?.promptCapabilities?.image).toBe(true)
    expect(initialized._meta?.steering).toEqual({ supported: true })
    expect(initialized.models).toBeUndefined()
    expect(initialized.configOptions).toBeUndefined()
  } finally {
    runtime.close()
    agent.close()
  }
})

it.each([
  { ...recorded.result, protocolVersion: 2 },
  { ...recorded.result, agentCapabilities: { loadSession: 'true' } }
])('rejects incompatible initialize evidence before it can be used', async (result) => {
  const agent = new AcpScriptedAgent()
  const runtime = new AcpSessionRuntime(agent.stdout, agent.stdin)
  agent.on('initialize', (request) => agent.reply(request, result))
  try {
    await expect(runtime.initialize()).rejects.toThrow()
  } finally {
    runtime.close()
    agent.close()
  }
})
