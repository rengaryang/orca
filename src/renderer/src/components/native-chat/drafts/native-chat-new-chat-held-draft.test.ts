// @vitest-environment happy-dom
import { beforeEach, expect, it } from 'vitest'
import {
  holdNativeChatNewChatDraft,
  settleNativeChatNewChatDraft
} from './native-chat-new-chat-held-draft'
import { clearNativeChatComposerDraftsForTests } from './native-chat-draft-reset'
import { hydrateNativeChatComposerDrafts } from './native-chat-composer-draft-load'
import {
  createMemoryNativeChatComposerDraftStorage,
  setNativeChatComposerDraftStorageForTests
} from './native-chat-composer-draft-storage'
import {
  readNativeChatComposerDraft,
  updateNativeChatComposerDraft
} from './native-chat-composer-draft-store'
import type { NativeChatPendingNewChatSend } from './native-chat-pending-new-chat-send'

const pending: NativeChatPendingNewChatSend = {
  sessionId: 'new',
  clientOperationId: '1796698487398-12345678123442348234123456789abc',
  clientMessageId: 'message',
  botId: 'bot',
  workspaceId: 'workspace',
  target: { kind: 'local' },
  fingerprint: 'a'.repeat(64),
  heldDraftScope: 'bot-new-chat-held:message',
  state: 'unknown'
}
beforeEach(async () => {
  clearNativeChatComposerDraftsForTests()
  setNativeChatComposerDraftStorageForTests(createMemoryNativeChatComposerDraftStorage())
  await hydrateNativeChatComposerDrafts()
})
it('separates submitted attachment refs from new edits, retains unknown custody and merges a refusal without overwriting edits', () => {
  updateNativeChatComposerDraft(
    'source',
    { text: 'first', images: [{ id: 'first', path: '/first.png' }] },
    'immediate'
  )
  holdNativeChatNewChatDraft('source', pending)
  expect(readNativeChatComposerDraft('source').text).toBe('')
  expect(readNativeChatComposerDraft(pending.heldDraftScope).images).toEqual([
    { id: 'first', path: '/first.png' }
  ])
  updateNativeChatComposerDraft(
    'source',
    { text: 'new edit', images: [{ id: 'new', path: '/new.png' }] },
    'immediate'
  )
  settleNativeChatNewChatDraft('source', pending, 'unknown')
  expect(readNativeChatComposerDraft('source').pendingNewChatSend).toEqual(pending)
  expect(readNativeChatComposerDraft(pending.heldDraftScope).text).toBe('first')
  settleNativeChatNewChatDraft('source', pending, 'refused')
  expect(readNativeChatComposerDraft('source').text).toBe('new edit\n\nfirst')
  expect(readNativeChatComposerDraft('source').images.map((image) => image.id)).toEqual([
    'new',
    'first'
  ])
  expect(readNativeChatComposerDraft('source').pendingNewChatSend).toBeUndefined()
  expect(readNativeChatComposerDraft(pending.heldDraftScope).text).toBe('')
})
it('accepted removes held refs only; source edits remain', () => {
  updateNativeChatComposerDraft('source', { text: 'first', images: [] }, 'immediate')
  holdNativeChatNewChatDraft('source', pending)
  updateNativeChatComposerDraft('source', { text: 'new edit' }, 'immediate')
  settleNativeChatNewChatDraft('source', pending, 'accepted')
  expect(readNativeChatComposerDraft('source').text).toBe('new edit')
  expect(readNativeChatComposerDraft('source').pendingNewChatSend).toBeUndefined()
  expect(readNativeChatComposerDraft(pending.heldDraftScope).text).toBe('')
})
