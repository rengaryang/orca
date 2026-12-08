// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import {
  resolveWorkspaceAction,
  startWorkspaceAgentSessionWithMessage
} from './workspace-agent-target'
import { publishBots } from '@/lib/bot-catalog-snapshot'
import { setLocalRuntimeCapabilitiesForTests } from '@/runtime/hosts/capabilities/local-runtime-capabilities'
import {
  clearRuntimeCompatibilityCache,
  markRuntimeEnvironmentCompatible
} from '@/runtime/rpc/compatibility/runtime-compatibility-cache'
import { BOTS_SESSION_START_MESSAGE_RUNTIME_CAPABILITY } from '../../../../shared/bots/bot-session-start-message'
import { createStructuredAgentSessionOperationId } from '../../../../shared/agent-session/lifecycle/operations/structured-agent-session-mutation'
import { parseAgentSessionOperationTimestamp } from '../../../../shared/agent-session/lifecycle/operations/agent-session-host-authority'
import {
  RUNTIME_PROTOCOL_VERSION,
  MIN_COMPATIBLE_RUNTIME_CLIENT_VERSION
} from '../../../../shared/remote-runtime/protocol/protocol-version'
import type { Bot } from '../../../../shared/bot-types'
import type { RuntimeStatus } from '../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { createBotNewChatSubmission } from '../native-chat/composer/submit/native-chat-bot-new-chat-submission'

const bot: Bot = {
  id: 'bot',
  name: 'Seeded Bot',
  hostId: LOCAL_EXECUTION_HOST_ID,
  folder: 'seeded',
  folderWorkspaceId: 'seeded',
  agent: 'pi',
  avatar: null,
  paused: false,
  notifications: { needsPermission: true, taskComplete: true, couldNotFinish: true },
  members: [],
  shares: [],
  slack: null,
  linear: null,
  github: null,
  chatSessionId: 'source',
  createdAt: 1,
  updatedAt: 1
}
afterEach(() => {
  vi.unstubAllGlobals()
  clearRuntimeCompatibilityCache()
  setLocalRuntimeCapabilitiesForTests(null)
  publishBots([])
})

it('admits only the resolved Bot RPC target with its dedicated capability, even if local create-message supports it', async () => {
  publishBots([bot])
  const resolved = {
    ...resolveWorkspaceAction(bot),
    target: { kind: 'environment' as const, environmentId: 'actual-bot-host' }
  }
  const operationId = createStructuredAgentSessionOperationId(
    () => '12345678-1234-4234-8234-123456789abc',
    1796698487398
  )
  expect(operationId).toBe('1796698487398-12345678123442348234123456789abc')
  expect(parseAgentSessionOperationTimestamp(operationId)).toBe(1796698487398)
  const params = {
    message: {
      clientMessageId: 'first-message',
      body: {
        kind: 'message' as const,
        role: 'user' as const,
        blocks: [{ type: 'text' as const, text: 'hello' }]
      }
    },
    messageStart: { sessionId: 'new-session', clientOperationId: operationId }
  }
  let admitted = 0
  let probeFails = true
  vi.stubGlobal('api', {
    ...window.api,
    runtimeEnvironments: {
      ...window.api?.runtimeEnvironments,
      getStatus: async () => {
        if (probeFails) {
          throw new Error('unknown host')
        }
        return null
      },
      call: async ({ method, params: submitted }: { method: string; params: unknown }) => {
        if (method === 'status.get') {
          throw new Error('unknown host')
        }
        if (method === 'bots.session.start') {
          expect(submitted).toEqual({ ...params, botId: 'bot' })
          admitted++
          return { ok: true, result: { sessionId: 'new-session', messageOutcome: 'accepted' } }
        }
        throw new Error(`Unexpected ${method}`)
      }
    }
  })
  setLocalRuntimeCapabilitiesForTests([
    BOTS_SESSION_START_MESSAGE_RUNTIME_CAPABILITY,
    'agentSession.create.message.v1'
  ])
  expect((await startWorkspaceAgentSessionWithMessage(resolved, params)).messageOutcome).toBe(
    'refused'
  )
  expect(admitted).toBe(0)
  const status = (capabilities: string[]): RuntimeStatus => ({
    runtimeId: 'fake-host',
    rendererGraphEpoch: 1,
    graphStatus: 'ready',
    authoritativeWindowId: null,
    liveTabCount: 1,
    liveLeafCount: 1,
    appVersion: '1.4.297',
    protocolVersion: RUNTIME_PROTOCOL_VERSION,
    minCompatibleMobileVersion: MIN_COMPATIBLE_RUNTIME_CLIENT_VERSION,
    runtimeProtocolVersion: RUNTIME_PROTOCOL_VERSION,
    minCompatibleRuntimeClientVersion: MIN_COMPATIBLE_RUNTIME_CLIENT_VERSION,
    capabilities
  })
  probeFails = false
  markRuntimeEnvironmentCompatible('actual-bot-host', status(['agentSession.create.message.v1']))
  expect((await startWorkspaceAgentSessionWithMessage(resolved, params)).messageOutcome).toBe(
    'refused'
  )
  expect(admitted).toBe(0)
  let released = false
  let attempted = false
  const uncertain = createBotNewChatSubmission({
    ...params.messageStart,
    clientMessageId: params.message.clientMessageId,
    submit: async () => {
      if (!attempted) {
        attempted = true
        throw new Error('lost response')
      }
      return startWorkspaceAgentSessionWithMessage(resolved, params, true)
    },
    consume: () => {
      throw new Error('Unverified host cannot prove acceptance')
    },
    release: () => {
      released = true
    }
  })
  await uncertain.run()
  await uncertain.retry()
  expect(uncertain.state).toBe('unknown')
  expect(released).toBe(false)
  expect(admitted).toBe(0)
  markRuntimeEnvironmentCompatible(
    'actual-bot-host',
    status([BOTS_SESSION_START_MESSAGE_RUNTIME_CAPABILITY])
  )
  expect(await startWorkspaceAgentSessionWithMessage(resolved, params)).toEqual({
    sessionId: 'new-session',
    messageOutcome: 'accepted'
  })
  expect(admitted).toBe(1)
})
