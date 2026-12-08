// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { useNativeChatStructuredComposerSend } from './use-native-chat-structured-composer-send'
import type { NativeChatStructuredComposerTransport } from './native-chat-structured-composer-transport'
import { createBotNewChatSubmission } from './native-chat-bot-new-chat-submission'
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
import {
  readNativeChatReplyTarget,
  setNativeChatReplyTarget,
  resetNativeChatReplyTargetsForTests
} from '../reply/native-chat-reply-target'
import { useNativeChatDraft } from '../../drafts/use-native-chat-draft'

const scope = 'agent-session:new-chat-custody'
beforeEach(async () => {
  clearNativeChatComposerDraftsForTests()
  resetNativeChatReplyTargetsForTests()
  setNativeChatComposerDraftStorageForTests(createMemoryNativeChatComposerDraftStorage())
  await hydrateNativeChatComposerDrafts()
})
afterEach(() => {
  cleanup()
  clearNativeChatComposerDraftsForTests()
})

it('unknown keeps the draft and reply leased; acceptance removes only submitted text and images, never new edits or replies', async () => {
  updateNativeChatComposerDraft(
    scope,
    { text: '/clear original', images: [{ id: 'submitted', path: '/original.png' }] },
    'immediate'
  )
  setNativeChatReplyTarget(scope, {
    id: 'first-reply',
    messageId: 'prior-message',
    author: 'agent',
    excerpt: 'earlier answer'
  })
  let admission: ReturnType<typeof createBotNewChatSubmission> | undefined
  let sentText = ''
  let attempt = 0
  const transport: NativeChatStructuredComposerTransport = {
    capturePresentation: () => () => true,
    send: () => {
      throw new Error('source send must not run')
    },
    dispatchCommand: () => {
      throw new Error('host command must not run')
    },
    optionsSurface: {
      getSnapshot: () => [],
      setOption: async () => ({ snapshot: [] }),
      invokeAction: async () => ({ snapshot: [] }),
      subscribe: () => () => {}
    },
    optionSnapshot: [],
    onError: () => {},
    runtime: 'local',
    runtimeEnvironmentId: null,
    sessionId: 'source',
    newChat: {
      capability: 'supported',
      pending: false,
      unknown: false,
      retry: () => {},
      send: async (text, _images, _request, custody) => {
        sentText = text
        admission = createBotNewChatSubmission({
          sessionId: 'new-session',
          clientMessageId: 'message',
          clientOperationId: '1796698487398-12345678123442348234123456789abc',
          submit: async () => ({
            sessionId: 'new-session',
            messageOutcome: attempt++ === 0 ? 'unknown' : 'accepted'
          }),
          ...custody
        })
        return (await admission.run()).messageOutcome === 'accepted'
      }
    }
  }
  const hook = renderHook(() => {
    const draft = useNativeChatDraft(scope, () => false)
    return useNativeChatStructuredComposerSend({
      agent: 'codex',
      draftScopeKey: scope,
      imageAttachments: [],
      structuredTransport: transport,
      isComposing: () => false,
      classifySend: () => 'command',
      clearSkillOrigin: () => {},
      setDraft: draft.setDraft,
      setCaret: () => {}
    })
  })
  await act(async () => {
    expect(
      await hook.result.current('/clear original', [{ id: 'submitted', path: '/original.png' }], {
        newChat: true
      })
    ).toBe(false)
  })
  expect(sentText).toBe(
    '> Replying to the earlier message from Codex:\n> earlier answer\n\n/clear original'
  )
  expect(readNativeChatComposerDraft(scope).text).toBe('/clear original')
  expect(readNativeChatReplyTarget(scope)?.id).toBe('first-reply')
  updateNativeChatComposerDraft(
    scope,
    {
      text: '/clear original plus new edit',
      images: [
        { id: 'submitted', path: '/original.png' },
        { id: 'new-image', path: '/new.png' }
      ]
    },
    'immediate'
  )
  setNativeChatReplyTarget(scope, {
    id: 'new-reply',
    messageId: 'different',
    author: 'agent',
    excerpt: 'new quote'
  })
  cleanup()
  if (!admission) {
    throw new Error('Missing submission custody')
  }
  await admission.retry()
  expect(readNativeChatComposerDraft(scope).text).toBe(' plus new edit')
  expect(readNativeChatComposerDraft(scope).images).toEqual([{ id: 'new-image', path: '/new.png' }])
  expect(readNativeChatReplyTarget(scope)?.id).toBe('new-reply')
})
