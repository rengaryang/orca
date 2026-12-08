import type { StructuredAgentSessionHostCapabilityState } from '../../../../../../shared/agent-session/capabilities/structured-agent-session-host-capability'
import type { NativeChatStructuredComposerTransport } from './native-chat-structured-composer-transport'

export function botNewChatSendAvailability(input: {
  bot: boolean
  working: boolean
  editing: boolean
  text: string
  images: readonly { pending?: boolean }[]
  pending: boolean
  capability: StructuredAgentSessionHostCapabilityState
}) {
  return {
    visible:
      input.bot &&
      input.working &&
      !input.editing &&
      (input.capability === 'supported' || input.pending) &&
      (input.text.trim() !== '' || input.images.length > 0 || input.pending),
    disabled:
      input.pending ||
      input.capability !== 'supported' ||
      input.images.some((image) => image.pending)
  }
}

export function nativeChatNewChatFieldProps(
  control: NativeChatStructuredComposerTransport['newChat'],
  input: {
    working: boolean
    editing: boolean
    text: string
    images: readonly { pending?: boolean }[]
    disabled: boolean
  }
) {
  const availability = botNewChatSendAvailability({
    ...input,
    bot: control !== undefined,
    working: input.working || control?.pending === true,
    pending: control?.pending === true,
    capability: control?.capability ?? 'unknown'
  })
  return {
    newChat:
      !input.editing && (availability.visible || (control && control.capability !== 'supported'))
        ? control
        : undefined,
    newChatDisabled: availability.disabled || input.disabled
  }
}

export function nativeChatNewChatAdmits(control: NativeChatStructuredComposerTransport['newChat']) {
  return control !== undefined && !control.pending && control.capability === 'supported'
}
