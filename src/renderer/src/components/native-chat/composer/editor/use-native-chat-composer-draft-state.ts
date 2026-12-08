import { useNativeChatDraft } from '../../drafts/use-native-chat-draft'
import { useNativeChatComposerCaret } from './use-native-chat-composer-caret'
import { useNativeChatLaunchDraftAdoption } from '../../drafts/use-native-chat-launch-draft-adoption'

export function useNativeChatComposerDraftState(
  scope: string,
  isComposing: () => boolean,
  launch: Pick<
    Parameters<typeof useNativeChatLaunchDraftAdoption>[0],
    'terminalTabId' | 'agent' | 'launchSeed'
  >
) {
  const draft = useNativeChatDraft(scope, isComposing)
  const caret = useNativeChatComposerCaret(scope, draft.draft.length)
  useNativeChatLaunchDraftAdoption({
    ...launch,
    draft: draft.draft,
    setDraft: draft.setDraft,
    setCaret: caret.setCaret
  })
  return { ...draft, ...caret }
}
