import type { DraftSubmission } from '../../drafts/native-chat-composer-draft-memory'
import { nativeChatComposerDraftLeftAfterSend } from '../../drafts/native-chat-composer-draft-comparison'
import {
  readNativeChatComposerDraft,
  updateNativeChatComposerDraft
} from '../../drafts/native-chat-composer-draft-store'
import { settleNativeChatReplySend } from '../reply/native-chat-reply-target'

export function consumeNativeChatNewChatDraft(
  scope: string,
  submission: DraftSubmission,
  replyId?: string
): void {
  if (!submission.draft) {
    return
  }
  settleNativeChatReplySend(scope, replyId)
  const left = nativeChatComposerDraftLeftAfterSend(
    readNativeChatComposerDraft(scope),
    submission.draft
  )
  if (readNativeChatComposerDraft(scope).pendingNewChatSend) {
    return
  }
  if (left) {
    updateNativeChatComposerDraft(scope, left, 'immediate')
  }
}
