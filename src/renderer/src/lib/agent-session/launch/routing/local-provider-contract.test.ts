import { describe, expect, it } from 'vitest'
import { hostChatAnswer } from './new-tab-agent-menu-rows'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../../shared/execution-host/execution-host'

const base = {
  executionHostId: LOCAL_EXECUTION_HOST_ID,
  hostCapabilities: [],
  settings: {},
  hostStructuredAgents: []
} as const

describe('unverified local provider chat contracts', () => {
  it.each(['doubao', 'trae', 'dbcode'] as const)('explains why %s remains CLI-only', (agent) => {
    expect(hostChatAnswer({ ...base, agent })).toBe('provider-contract')
  })

  it('retains the ordinary missing-provider result for unrelated agents', () => {
    expect(hostChatAnswer({ ...base, agent: 'aider' })).toBe('not-on-host')
  })
})
