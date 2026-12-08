import type { NativeChatPendingNewChatSend } from './native-chat-pending-new-chat-send'
import {
  readNativeChatComposerDraft,
  updateNativeChatComposerDraft,
  appendToNativeChatComposerDraft
} from './native-chat-composer-draft-store'
import { deleteNativeChatComposerDraft } from './native-chat-composer-draft-removal'
import { moveNativeChatStagedFiles } from './native-chat-draft-attachment-staging'
import type { NativeChatComposerDraft } from './native-chat-composer-draft-storage'
import { nativeChatComposerDraftLeftAfterSend } from './native-chat-composer-draft-comparison'

export function holdNativeChatNewChatDraft(
  source: string,
  pending: NativeChatPendingNewChatSend,
  submitted: NativeChatComposerDraft = readNativeChatComposerDraft(source),
  sourceSubmitted: NativeChatComposerDraft = submitted
): void {
  updateNativeChatComposerDraft(
    pending.heldDraftScope,
    { ...submitted, pendingNewChatSend: undefined },
    'immediate'
  )
  const left = nativeChatComposerDraftLeftAfterSend(
    readNativeChatComposerDraft(source),
    sourceSubmitted
  )
  moveNativeChatStagedFiles(source, pending.heldDraftScope)
  updateNativeChatComposerDraft(
    source,
    { ...(left ?? readNativeChatComposerDraft(source)), pendingNewChatSend: pending },
    'immediate'
  )
}

export function settleNativeChatNewChatDraft(
  source: string,
  pending: NativeChatPendingNewChatSend,
  outcome: 'accepted' | 'refused' | 'unknown'
): void {
  if (outcome === 'unknown') {
    updateNativeChatComposerDraft(
      source,
      { pendingNewChatSend: { ...pending, state: 'unknown' } },
      'immediate'
    )
    return
  }
  const held = readNativeChatComposerDraft(pending.heldDraftScope)
  if (outcome === 'refused') {
    if (!appendToNativeChatComposerDraft(source, held)) {
      return
    }
    moveNativeChatStagedFiles(pending.heldDraftScope, source)
  }
  updateNativeChatComposerDraft(source, { pendingNewChatSend: undefined }, 'immediate')
  deleteNativeChatComposerDraft(pending.heldDraftScope)
}
