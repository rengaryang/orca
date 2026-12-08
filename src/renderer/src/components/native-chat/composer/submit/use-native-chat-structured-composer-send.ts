import { serializeNativeChatAgentReferences } from '../pickers/native-chat-agent-reference-send'
import {
  readNativeChatReplyTarget,
  nativeChatReplyCustody,
  restoreNativeChatReplyTarget,
  settleNativeChatReplySend
} from '../reply/native-chat-reply-target'
import { withNativeChatReplyContext } from '../reply/native-chat-reply-quote'
import type { NativeChatPickerState } from '../pickers/use-native-chat-picker-state'
import { captureNativeChatSendStaging } from './native-chat-new-chat-staging'
import { mayHoldAgentReferences } from '../../../../../../shared/orchestration/mailbox/orchestration-agent-reference'
import { formatAgentTypeLabel } from '../../../../../../shared/agent-status/presentation/agent-type-label'
import {
  promptHasInteractionModeSkill,
  promptSkillRefs
} from '../editor/native-chat-prompt-document'
import type { StructuredAgentSessionAttachmentPreparation } from '../../session/structured/delivery/structured-agent-session-send-slot'
import { useCallback } from 'react'
import { completeNativeChatStructuredUserAction } from './native-chat-structured-user-action'
import {
  isStructuredAgentSessionGoalCommand,
  structuredAgentSessionCommandChangesConversation
} from '../../../../../../shared/agent-session/view/structured-agent-session-composer'
import type { AgentType } from '../../../../../../shared/agent-status/contracts/agent-status-types'
import { nativeChatHostCommand } from './native-chat-host-command'
import { dispatchNativeChatStructuredComposerText } from './native-chat-structured-composer-dispatch'
import type { NativeChatComposerSendIntent } from './native-chat-composer-send-intent'
import type { NativeChatStructuredComposerTransport } from './native-chat-structured-composer-transport'
import type { NativeChatComposerImageAttachment } from '../../attachments/chips/native-chat-image-attachment'
import { nativeChatAttachImagesAgainReason } from '../../attachments/chips/native-chat-image-reattach'
import { translate } from '@/i18n/i18n'
import { nativeChatStructuredSendError } from './native-chat-structured-send-error'
import { consumeNativeChatNewChatDraft } from './native-chat-new-chat-draft-consume'
import { dispatchNativeChatNewChat } from './native-chat-new-chat-dispatch'
import {
  captureNativeChatComposerSubmission,
  subscribeToNativeChatComposerDraftAppend
} from '../../drafts/native-chat-composer-draft-memory'
import { nativeChatNewChatAdmits } from './native-chat-bot-new-chat-availability'
import {
  finishNativeChatComposerSubmission,
  readNativeChatComposerDraft,
  updateNativeChatComposerDraft
} from '../../drafts/native-chat-composer-draft-store'
import { nativeChatComposerDraftLeftAfterSend } from '../../drafts/native-chat-composer-draft-comparison'
import {
  admitNativeChatPastedText,
  projectNativeChatPastedText
} from '../../paste/native-chat-composer-pasted-text-references'

export type UseNativeChatStructuredComposerSendArgs = {
  agent: AgentType
  draftScopeKey: string
  imageAttachments: readonly NativeChatComposerImageAttachment[]
  structuredTransport?: NativeChatStructuredComposerTransport
  isComposing: () => boolean
  /** The picker's reading of the text: a command, the chat's or the agent's, never carries a reply. */
  classifySend: NativeChatPickerState['classifySend']
  clearSkillOrigin: () => void
  setDraft: (value: string) => void
  setCaret: (caret: number) => void
}

export type NativeChatStructuredComposerSend = (
  text: string,
  attachments?: readonly NativeChatComposerImageAttachment[],
  intent?: NativeChatComposerSendIntent
) => Promise<boolean>

/** Clear submitted composer content only after structured transport acceptance. */
export function useNativeChatStructuredComposerSend({
  agent,
  draftScopeKey,
  imageAttachments,
  structuredTransport,
  isComposing,
  classifySend,
  clearSkillOrigin,
  setDraft,
  setCaret
}: UseNativeChatStructuredComposerSendArgs): NativeChatStructuredComposerSend {
  return useCallback<NativeChatStructuredComposerSend>(
    async (text, attachments = imageAttachments, intent): Promise<boolean> => {
      if (!structuredTransport || attachments.some((attachment) => attachment.pending)) {
        return false
      }
      if (!intent?.newChat && structuredTransport.newChat?.pending) {
        return false
      }
      if (!admitNativeChatPastedText(draftScopeKey, text, structuredTransport.onError)) {
        return false
      }
      const submitted = readNativeChatComposerDraft(draftScopeKey)
      const submittedText = text
      text = projectNativeChatPastedText(text, submitted.pastedTextFiles)
      const newChat = intent?.newChat === true
      if (newChat && !nativeChatNewChatAdmits(structuredTransport.newChat)) {
        return false
      }
      const pickedModeSkill = promptHasInteractionModeSkill(agent, text, submitted.document)
      const classification = classifySend(text)
      const hostCommand =
        !newChat && !pickedModeSkill && nativeChatHostCommand(text, structuredTransport, agent)
      if (
        !newChat &&
        structuredTransport.sendBlockedReason !== undefined &&
        (!hostCommand || structuredAgentSessionCommandChangesConversation(text, agent))
      ) {
        return false
      }
      const attachAgain = nativeChatAttachImagesAgainReason(attachments)
      if (attachAgain) {
        structuredTransport.onError(attachAgain)
        return false
      }
      if (attachments.length > 0 && hostCommand) {
        structuredTransport.onError(
          translate(
            'components.native-chat.composer.commandAttachmentsUnsupported',
            'Remove attachments before using a chat-session command.'
          )
        )
        return false
      }
      if (hostCommand && structuredAgentSessionCommandChangesConversation(text, agent)) {
        structuredTransport.onSubmitted?.()
      }
      const isCurrent = structuredTransport.capturePresentation()
      const revealAdmitted =
        structuredTransport.captureAdmittedReveal?.() ?? structuredTransport.onSubmitted
      if (
        mayHoldAgentReferences(submittedText) &&
        (!hostCommand ||
          (structuredTransport.threadGoal && isStructuredAgentSessionGoalCommand(text)))
      ) {
        text = serializeNativeChatAgentReferences(
          submittedText,
          submitted.document,
          submitted.pastedTextFiles,
          hostCommand ? 'goal' : 'message'
        )
      }
      const reply =
        !hostCommand && (newChat || (!pickedModeSkill && classification !== 'command'))
          ? readNativeChatReplyTarget(draftScopeKey)
          : null
      if (reply) {
        text = withNativeChatReplyContext(text, reply, formatAgentTypeLabel(agent))
      }
      const submission = captureNativeChatComposerSubmission(draftScopeKey)
      let consumed = false
      let replyTakenAt: number | undefined
      let completeAddition = false
      submission.stopObserving = subscribeToNativeChatComposerDraftAppend(
        draftScopeKey,
        (addition) => {
          if (typeof addition !== 'function' && addition.document !== undefined) {
            completeAddition = true
          }
        }
      )
      const stagedInput = captureNativeChatSendStaging(
        draftScopeKey,
        text,
        attachments,
        structuredTransport,
        hostCommand,
        newChat
      )
      let transferred = false
      const consume = () => {
        const submitted = submission.draft
        if (!submitted || consumed) {
          return
        }
        consumed = true
        if (newChat) {
          consumeNativeChatNewChatDraft(draftScopeKey, submission, reply?.id)
          return
        }
        if (settleNativeChatReplySend(draftScopeKey, reply?.id) && reply) {
          replyTakenAt = nativeChatReplyCustody(draftScopeKey)
        }
        const left = nativeChatComposerDraftLeftAfterSend(
          readNativeChatComposerDraft(draftScopeKey),
          submitted
        )
        if (!left) {
          return
        }
        if (completeAddition) {
          updateNativeChatComposerDraft(
            draftScopeKey,
            { ...left, document: left.document },
            'immediate'
          )
        }
        if (hostCommand && !isCurrent()) {
          if (!completeAddition) {
            updateNativeChatComposerDraft(
              draftScopeKey,
              { text: left.text, document: undefined, images: left.images },
              'immediate'
            )
          }
          return
        }
        updateNativeChatComposerDraft(draftScopeKey, { images: left.images }, 'immediate')
        // A live composition owns the field, which keeps only what it composed once cleared.
        const composing = isComposing()
        setDraft(composing ? '' : left.text)
        setCaret(composing ? 0 : left.text.length)
        clearSkillOrigin()
      }
      const recoversDraft = () => {
        const current = readNativeChatComposerDraft(draftScopeKey)
        return (
          consumed &&
          (!hostCommand || (current.text.trim() === '' && (current.images?.length ?? 0) === 0))
        )
      }
      // A refusal after the pending hand-off restores the draft; the reply it carried comes back with it.
      const returnReply = () => {
        if (reply && replyTakenAt !== undefined) {
          restoreNativeChatReplyTarget(draftScopeKey, reply, replyTakenAt)
        }
      }
      const targetSelection = structuredTransport.harnessSwitch?.targetSelection
      const prepareAttachments: StructuredAgentSessionAttachmentPreparation | undefined =
        stagedInput ? (input) => stagedInput.prepare(input, structuredTransport) : undefined
      if (newChat && structuredTransport.newChat) {
        return dispatchNativeChatNewChat(
          structuredTransport.newChat,
          text,
          attachments,
          draftScopeKey,
          submission,
          stagedInput,
          consume
        )
      }
      return dispatchNativeChatStructuredComposerText(
        structuredTransport,
        text,
        attachments,
        promptSkillRefs(submission.draft?.document),
        {
          ...intent,
          ...(targetSelection ? { targetSelection } : {}),
          ...(prepareAttachments
            ? { prepareAttachments, onSettled: () => stagedInput?.release() }
            : {}),
          // Read if the message comes back: only a reply this send took, still undecided since, returns.
          ...(reply ? { replyCustody: () => replyTakenAt ?? null } : {})
        },
        consume
      )
        .then(({ accepted, error, refusedWhile, revealsTranscript }) => {
          if (!hostCommand || isCurrent()) {
            structuredTransport.onError(error, refusedWhile ? { refusedWhile } : undefined)
          }
          if (!accepted) {
            finishNativeChatComposerSubmission(draftScopeKey, submission, recoversDraft())
            returnReply()
            return false
          }
          transferred = true
          completeNativeChatStructuredUserAction(
            agent,
            structuredTransport,
            revealsTranscript && (!hostCommand || isCurrent()) ? revealAdmitted : undefined
          )
          consume()
          return true
        })
        .catch((error) => {
          finishNativeChatComposerSubmission(draftScopeKey, submission, recoversDraft())
          returnReply()
          if (hostCommand && !isCurrent()) {
            return false
          }
          const notice = nativeChatStructuredSendError(error, agent, hostCommand)
          structuredTransport.onError(notice.text, { errorText: notice.errorText })
          return false
        })
        .finally(() => {
          if (!transferred) {
            stagedInput?.release()
          }
          finishNativeChatComposerSubmission(draftScopeKey, submission)
        })
    },
    [
      agent,
      classifySend,
      clearSkillOrigin,
      draftScopeKey,
      imageAttachments,
      isComposing,
      setCaret,
      setDraft,
      structuredTransport
    ]
  )
}
