import type { NativeChatStructuredComposerTransport } from './native-chat-structured-composer-transport'
import type { NativeChatComposerImageAttachment } from '../../attachments/chips/native-chat-image-attachment'
import type { DraftSubmission } from '../../drafts/native-chat-composer-draft-memory'
import { finishNativeChatComposerSubmission } from '../../drafts/native-chat-composer-draft-store'
import { promptSkillRefs } from '../editor/native-chat-prompt-document'
import type { captureNativeChatStagedInput } from '../../drafts/native-chat-draft-attachment-staging'

export function dispatchNativeChatNewChat(
  control: NonNullable<NativeChatStructuredComposerTransport['newChat']>,
  text: string,
  attachments: readonly NativeChatComposerImageAttachment[],
  scope: string,
  submission: DraftSubmission,
  staged: ReturnType<typeof captureNativeChatStagedInput> | undefined,
  consume: () => void
) {
  return control.send(
    text,
    attachments,
    { skills: promptSkillRefs(submission.draft?.document) },
    {
      consume,
      submittedDraft: submission.draft,
      ...(staged ? { prepare: staged.prepare } : {}),
      release: () => {
        staged?.release()
        finishNativeChatComposerSubmission(scope, submission)
      }
    }
  )
}
