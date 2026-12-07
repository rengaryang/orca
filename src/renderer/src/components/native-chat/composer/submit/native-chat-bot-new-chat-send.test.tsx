// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import {
  nativeChatBotNewChatSend,
  nativeChatBotOffersNewChatSend
} from './native-chat-bot-new-chat-send'
import { useNativeChatStructuredComposerSend } from './use-native-chat-structured-composer-send'
import type { NativeChatStructuredComposerTransport } from './native-chat-structured-composer-transport'
import { useNativeChatDraft } from '../../drafts/use-native-chat-draft'
import {
  readNativeChatComposerDraft,
  updateNativeChatComposerDraft
} from '../../drafts/native-chat-composer-draft-store'
import { clearNativeChatComposerDraftsForTests } from '../../drafts/native-chat-draft-reset'
import type { Bot } from '../../../../../../shared/bot-types'

const rpc = vi.hoisted(() => ({ start: vi.fn(), open: vi.fn(), activate: vi.fn() }))
vi.mock('@/components/bots/workspace-agent-target', () => ({
  resolveWorkspaceAction: (bot: Bot, workspaceId: string) => ({
    agent: bot,
    workspaceId,
    isOwnWorkspace: true
  }),
  startWorkspaceAgentSession: rpc.start
}))
vi.mock('@/components/bots/bot-session-open', () => ({ openBotChatTab: rpc.open }))
vi.mock('@/lib/agent-session/open/activate-ai-vault-structured-session', () => ({
  activateAiVaultStructuredSession: rpc.activate
}))
vi.mock('@/components/native-chat/telemetry/native-chat-telemetry', () => ({
  emitNativeChatMessageSent: vi.fn()
}))

const scope = 'agent-session:new-chat-source'
const images = [{ id: 'ready-image', path: '/ready.png', previewUrl: 'data:image/png;base64,a' }]
// The callback reads only identity; workspace resolution is the RPC boundary in this fixture.
// oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: this unit reads only Bot identity fields; workspace resolution is mocked.
const bot = { id: 'bot-one', agent: 'codex' } as Bot

function fixture() {
  const pending = vi.fn()
  const transport: NativeChatStructuredComposerTransport = {
    capturePresentation: () => () => true,
    send: vi.fn(() => true),
    sendNewChat: nativeChatBotNewChatSend(bot, 'folder:home', 'codex', pending),
    dispatchCommand: vi.fn(async () => ({ handled: false, accepted: false, error: null })),
    optionsSurface: {
      getSnapshot: () => [],
      setOption: vi.fn(),
      invokeAction: vi.fn(),
      subscribe: () => () => {}
    },
    optionSnapshot: [],
    onError: vi.fn(),
    runtime: 'local',
    sessionId: 'source',
    runtimeEnvironmentId: null
  }
  const hook = renderHook(() => {
    const draft = useNativeChatDraft(scope, () => false)
    return useNativeChatStructuredComposerSend({
      agent: 'codex',
      draftScopeKey: scope,
      imageAttachments: images,
      structuredTransport: transport,
      isComposing: () => false,
      classifySend: () => 'chat',
      clearSkillOrigin: vi.fn(),
      setDraft: draft.setDraft,
      setCaret: vi.fn()
    })
  })
  return { send: hook.result.current, transport, pending }
}

afterEach(() => {
  cleanup()
  clearNativeChatComposerDraftsForTests()
  vi.clearAllMocks()
})

it('hands off a separate first message with images, preserving edits made during admission', async () => {
  const admission = Promise.withResolvers<string>()
  rpc.start.mockReturnValue(admission.promise)
  rpc.open.mockResolvedValue(true)
  updateNativeChatComposerDraft(scope, { text: 'hello', images }, 'immediate')
  const { send, transport, pending } = fixture()
  let sent: Promise<boolean> | undefined
  await act(async () => {
    sent = send('hello', images, { newChat: true })
  })
  expect(readNativeChatComposerDraft(scope).text).toBe('')
  expect(readNativeChatComposerDraft(scope).images).toEqual([])
  expect(pending).toHaveBeenCalledWith(true)
  expect(transport.send).not.toHaveBeenCalled()
  expect(transport.dispatchCommand).not.toHaveBeenCalled()
  expect(rpc.start).toHaveBeenCalledWith(
    bot,
    {
      agent: 'codex',
      message: {
        clientMessageId: expect.any(String),
        body: {
          kind: 'message',
          role: 'user',
          blocks: [
            { type: 'text', text: 'hello' },
            { type: 'image-ref', path: '/ready.png' }
          ]
        }
      }
    },
    'folder:home'
  )
  await act(async () => {
    updateNativeChatComposerDraft(scope, { text: 'later' }, 'immediate')
  })
  await act(async () => {
    admission.resolve('new-session')
    expect(await sent).toBe(true)
  })
  expect(readNativeChatComposerDraft(scope).text).toBe('later')
  expect(rpc.open).toHaveBeenCalledWith(bot, 'new-session')
  expect(pending).toHaveBeenLastCalledWith(false)
})

it('returns text and image custody on creation failure and can retry without sending to the source', async () => {
  const admission = Promise.withResolvers<string>()
  rpc.start.mockReturnValue(admission.promise)
  updateNativeChatComposerDraft(scope, { text: 'retry me', images }, 'immediate')
  const { send, transport } = fixture()
  let sent: Promise<boolean> | undefined
  await act(async () => {
    sent = send('retry me', images, { newChat: true })
  })
  await act(async () => {
    admission.reject(new Error('creation refused'))
    expect(await sent).toBe(false)
  })
  expect(readNativeChatComposerDraft(scope).text).toBe('retry me')
  expect(readNativeChatComposerDraft(scope).images).toEqual(images)
  expect(transport.onError).toHaveBeenCalledWith(
    expect.any(String),
    expect.objectContaining({ errorText: expect.any(String) })
  )
  expect(rpc.open).not.toHaveBeenCalled()
  rpc.start.mockResolvedValue('retry-session')
  await act(async () => {
    expect(await send('retry me', images, { newChat: true })).toBe(true)
  })
  expect(readNativeChatComposerDraft(scope).text).toBe('')
  expect(transport.send).not.toHaveBeenCalled()
})

it('holds incomplete images, empty messages and a second concurrent start', async () => {
  const admission = Promise.withResolvers<string>()
  rpc.start.mockReturnValue(admission.promise)
  const { send } = fixture()
  await act(async () => {
    expect(await send('wait', [{ id: 'upload', path: '', pending: true }], { newChat: true })).toBe(
      false
    )
    expect(await send('', [], { newChat: true })).toBe(false)
  })
  expect(rpc.start).not.toHaveBeenCalled()
  let sent: Promise<boolean> | undefined
  await act(async () => {
    sent = send('first', [], { newChat: true })
  })
  await act(async () => {
    expect(await send('second', [], { newChat: true })).toBe(false)
  })
  expect(rpc.start).toHaveBeenCalledTimes(1)
  await act(async () => {
    admission.resolve('one')
    await sent
  })
})

it('does not restore an admitted message if its tab cannot be opened', async () => {
  rpc.start.mockResolvedValue('created')
  rpc.open.mockRejectedValue(new Error('tab unavailable'))
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
  updateNativeChatComposerDraft(scope, { text: 'only once', images }, 'immediate')
  const { send } = fixture()
  await act(async () => {
    expect(await send('only once', images, { newChat: true })).toBe(true)
  })
  expect(readNativeChatComposerDraft(scope).text).toBe('')
  consoleError.mockRestore()
})

it('offers a new-chat send only for a running bot chat', () => {
  expect(nativeChatBotOffersNewChatSend(bot, 'codex', true)).toBe(true)
  expect(nativeChatBotOffersNewChatSend(bot, 'codex', false)).toBe(false)
  expect(nativeChatBotOffersNewChatSend(null, 'codex', true)).toBe(false)
  expect(nativeChatBotOffersNewChatSend(bot, 'terminal', true)).toBe(false)
})
