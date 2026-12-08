import {
  captureNativeChatStagedInput,
  hasNativeChatStagedFiles,
  hasRestoredNativeChatDraftPaths
} from '../../drafts/native-chat-draft-attachment-staging'
import type { NativeChatStructuredComposerTransport } from './native-chat-structured-composer-transport'
import type { NativeChatComposerImageAttachment } from '../../attachments/chips/native-chat-image-attachment'

export function captureNativeChatSendStaging(
  scope: string,
  text: string,
  attachments: readonly NativeChatComposerImageAttachment[],
  transport: NativeChatStructuredComposerTransport,
  hostCommand: boolean,
  newChat: boolean
) {
  return !hostCommand &&
    !transport.attachmentStagingScope &&
    (newChat ||
      hasNativeChatStagedFiles(scope) ||
      (transport.runtimeEnvironmentId !== null && hasRestoredNativeChatDraftPaths(scope)))
    ? captureNativeChatStagedInput(scope, { text, attachments })
    : undefined
}
