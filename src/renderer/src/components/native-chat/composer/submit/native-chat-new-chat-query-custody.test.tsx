// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { Bot } from '../../../../../../shared/bot-types'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../../shared/execution-host/execution-host'
import { useNativeChatNewChatSend } from './use-native-chat-new-chat-send'
import { useNativeChatStructuredComposerSend } from './use-native-chat-structured-composer-send'
import type { NativeChatStructuredComposerTransport } from './native-chat-structured-composer-transport'
import { clearNativeChatComposerDraftsForTests } from '../../drafts/native-chat-draft-reset'
import { hydrateNativeChatComposerDrafts } from '../../drafts/native-chat-composer-draft-load'
import {
  createMemoryNativeChatComposerDraftStorage,
  setNativeChatComposerDraftStorageForTests
} from '../../drafts/native-chat-composer-draft-storage'
import {
  readNativeChatComposerDraft,
  updateNativeChatComposerDraft
} from '../../drafts/native-chat-composer-draft-store'
import { nativeChatComposerDraftWritesSettled } from '../../drafts/native-chat-composer-draft-persistence'
import { useNativeChatDraft } from '../../drafts/use-native-chat-draft'

const rpc = vi.hoisted(() => ({
  start: vi.fn(),
  query: vi.fn(),
  activate: vi.fn(async () => true)
}))
vi.mock('../../../bots/workspace-agent-target', () => ({
  resolveWorkspaceAction: (bot: Bot) => ({
    agent: bot,
    workspaceId: 'teammate-workspace',
    catalogHostId: bot.hostId,
    target: { kind: 'environment', environmentId: 'teammate-host' },
    activationTarget: { kind: 'environment', environmentId: 'teammate-host' },
    isOwnWorkspace: false
  }),
  startWorkspaceAgentSessionWithMessage: rpc.start,
  queryWorkspaceAgentSessionMessage: rpc.query
}))
vi.mock('@/runtime/native-chat/host-capabilities/structured-agent-session-host-capability', () => ({
  useStructuredAgentSessionHostCapabilityState: () => 'supported'
}))
vi.mock('@/lib/agent-session/open/activate-ai-vault-structured-session', () => ({
  activateAiVaultStructuredSession: rpc.activate
}))
vi.mock('@/lib/bot-catalog', () => ({ refreshBotHost: vi.fn(async () => {}) }))
vi.mock('@/runtime/rpc/calls/runtime-rpc-call', () => ({
  callRuntimeRpc: vi.fn(async () => ({ chats: [{ chatId: 'shared-new-admitted' }] }))
}))

const source = 'agent-session:query-prefix-source'
const bot: Bot = {
  id: 'query-bot',
  name: 'Seeded',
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
  chatSessionId: 'query-prefix-source',
  createdAt: 1,
  updatedAt: 1
}
afterEach(() => {
  cleanup()
  clearNativeChatComposerDraftsForTests()
  vi.clearAllMocks()
})

it.each([true, false])(
  'Check accepted consumes held custody once and preserves new edits (working=%s)',
  async (working) => {
    clearNativeChatComposerDraftsForTests()
    setNativeChatComposerDraftStorageForTests(createMemoryNativeChatComposerDraftStorage())
    await hydrateNativeChatComposerDrafts()
    updateNativeChatComposerDraft(source, { text: 'first', images: [] }, 'immediate')
    rpc.start.mockResolvedValue({ sessionId: 'request-id', messageOutcome: 'unknown' })
    rpc.query.mockResolvedValue({ sessionId: 'shared-new-admitted', messageOutcome: 'accepted' })
    const hook = renderHook(() => {
      const draft = useNativeChatDraft(source, () => false)
      const newChat = useNativeChatNewChatSend({
        bot,
        workspaceId: 'teammate-workspace',
        sourceSessionId: 'query-prefix-source',
        working,
        onError: () => {}
      })
      const transport: NativeChatStructuredComposerTransport = {
        newChat,
        capturePresentation: () => () => true,
        send: () => {
          throw new Error('Source send must not run')
        },
        dispatchCommand: () => {
          throw new Error('Source command must not run')
        },
        optionsSurface: {
          getSnapshot: () => [],
          setOption: async () => ({ snapshot: [] }),
          invokeAction: async () => ({ snapshot: [] }),
          subscribe: () => () => {}
        },
        optionSnapshot: [],
        onError: () => {},
        runtime: 'remote',
        runtimeEnvironmentId: 'teammate-host',
        sessionId: 'query-prefix-source'
      }
      const send = useNativeChatStructuredComposerSend({
        agent: 'pi',
        draftScopeKey: source,
        imageAttachments: [],
        structuredTransport: transport,
        isComposing: () => false,
        classifySend: () => 'chat',
        clearSkillOrigin: () => {},
        setDraft: draft.setDraft,
        setCaret: () => {}
      })
      return { newChat, send }
    })
    await act(async () => {
      expect(await hook.result.current.send('first', [], { newChat: true })).toBe(false)
    })
    const pending = readNativeChatComposerDraft(source).pendingNewChatSend
    if (!pending) {
      throw new Error('Missing pending custody')
    }
    expect(readNativeChatComposerDraft(source).text).toBe('')
    expect(readNativeChatComposerDraft(pending.heldDraftScope).text).toBe('first')
    await act(async () => {
      updateNativeChatComposerDraft(source, { text: 'first plus new edit' }, 'immediate')
    })
    await act(async () => {
      hook.result.current.newChat?.retry()
      await vi.waitFor(() => expect(rpc.activate).toHaveBeenCalledTimes(1))
      await nativeChatComposerDraftWritesSettled()
    })
    expect(readNativeChatComposerDraft(source).text).toBe('first plus new edit')
    expect(readNativeChatComposerDraft(source).pendingNewChatSend).toBeUndefined()
    expect(readNativeChatComposerDraft(pending.heldDraftScope).text).toBe('')
    expect(rpc.start).toHaveBeenCalledTimes(1)
    expect(rpc.query).toHaveBeenCalledTimes(1)
    expect(rpc.query.mock.calls[0][1].messageStart).toEqual({
      sessionId: pending.sessionId,
      clientOperationId: pending.clientOperationId
    })
    expect(rpc.activate.mock.calls).toEqual([
      [
        {
          structuredSession: { workspaceId: 'teammate-workspace', sessionId: 'shared-new-admitted' }
        },
        undefined,
        { kind: 'environment', environmentId: 'teammate-host' }
      ]
    ])
  }
)
