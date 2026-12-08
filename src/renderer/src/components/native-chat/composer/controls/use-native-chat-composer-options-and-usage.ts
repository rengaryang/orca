import { useNativeChatComposerSessionOptions } from './use-native-chat-composer-session-options'
import { useNativeChatContextUsageSummary } from '../../usage/use-native-chat-context-usage-summary'

export function useNativeChatComposerOptionsAndUsage(
  args: Parameters<typeof useNativeChatComposerSessionOptions>[0]
) {
  return {
    sessionOptions: useNativeChatComposerSessionOptions(args),
    contextUsageSummary: useNativeChatContextUsageSummary(args.structuredTransport)
  }
}
