import { expect, it } from 'vitest'
import { parseStoredNativeChatComposerDraft } from './native-chat-composer-draft-storage'

it('round-trips restart custody references without persisting a duplicate body, and reads old drafts unchanged', () => {
  const old = { text: 'hello', images: [{ id: 'image', path: '/staged/image.png' }], savedAt: 1 }
  expect(parseStoredNativeChatComposerDraft(old)).toEqual(old)
  const pendingNewChatSend = {
    sessionId: 'new-session',
    clientOperationId: '1796698487398-12345678123442348234123456789abc',
    clientMessageId: 'first-message',
    target: { kind: 'environment', environmentId: 'actual-bot-host' },
    botId: 'bot',
    workspaceId: 'workspace',
    heldDraftScope: 'bot-new-chat-held:first-message',
    fingerprint: 'a'.repeat(64),
    state: 'unknown'
  }
  const restarted = parseStoredNativeChatComposerDraft(
    JSON.parse(JSON.stringify({ ...old, pendingNewChatSend }))
  )
  expect(restarted).toEqual({ ...old, pendingNewChatSend })
  expect(Object.keys(restarted?.pendingNewChatSend ?? {}).sort()).toEqual([
    'botId',
    'clientMessageId',
    'clientOperationId',
    'fingerprint',
    'heldDraftScope',
    'sessionId',
    'state',
    'target',
    'workspaceId'
  ])
  expect(
    parseStoredNativeChatComposerDraft({
      ...old,
      pendingNewChatSend: { ...pendingNewChatSend, clientOperationId: 'uuid-only' }
    })
  ).toBeNull()
})
