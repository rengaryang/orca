import type { NativeChatStructuredComposerTransport } from './native-chat-structured-composer-transport'

export function nativeChatComposerAvailability(
  transport: NativeChatStructuredComposerTransport | undefined,
  targetPtyId: string | null,
  [canSend, unavailableHint, inputOwnedByCard]: readonly [boolean, string | undefined, boolean]
): readonly [boolean, boolean, boolean] {
  const [hasPty, disabled] = transport
    ? [true, !canSend || unavailableHint !== undefined]
    : [targetPtyId !== null, targetPtyId === null || !canSend || inputOwnedByCard]
  const attachDisabled =
    disabled || (transport?.runtime === 'remote' && transport.sessionPending === true)
  return [hasPty, disabled, attachDisabled]
}
