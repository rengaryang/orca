import { useCallback } from 'react'
import type { NativeChatStructuredComposerTransport } from './native-chat-structured-composer-transport'
import type { NativeChatComposerSendIntent } from './native-chat-composer-send-intent'

export function useNativeChatNewChatSend(
  transport: NativeChatStructuredComposerTransport | undefined,
  send: (intent?: NativeChatComposerSendIntent) => void,
  held: boolean
): (() => void) | undefined {
  const run = useCallback(() => {
    if (!held) {
      send({ newChat: true })
    }
  }, [held, send])
  return transport?.sendNewChat ? run : undefined
}

export function nativeChatNewChatSendHeld(
  transport: NativeChatStructuredComposerTransport | undefined,
  text: string,
  imageCount: number
): boolean {
  return (
    transport?.sendOut === true || !transport?.sendNewChat || (!text.trim() && imageCount === 0)
  )
}
