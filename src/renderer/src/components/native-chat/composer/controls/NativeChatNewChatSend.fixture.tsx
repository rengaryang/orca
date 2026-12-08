import { defineFixture } from '../../../../component-fixtures/component-fixture'
import {
  NativeChatNewChatSendButton,
  NativeChatNewChatSendNotice
} from './NativeChatNewChatSendControl'

function Surface({
  state
}: {
  state: 'supported' | 'unsupported' | 'unknown' | 'pending' | 'ambiguous' | 'refused'
}) {
  const control = {
    capability: state === 'unsupported' || state === 'unknown' ? state : ('supported' as const),
    pending: state === 'pending' || state === 'ambiguous',
    unknown: state === 'ambiguous',
    reason:
      state === 'ambiguous'
        ? 'Admission is unknown. The submitted draft and image remain held.'
        : undefined,
    retry: () => {},
    replay: () => {},
    send: async () => false
  }
  return (
    <div className="native-chat-appearance bg-background text-chat-foreground p-4 space-y-3">
      <div className="border rounded-md p-3">Seeded draft with an image</div>
      {state === 'refused' ? (
        <p role="status" className="text-xs text-chat-foreground-faint">
          Message refused. Submitted content is back; new edits are unchanged.
        </p>
      ) : null}
      <NativeChatNewChatSendButton
        control={control}
        disabled={control.pending || control.capability !== 'supported'}
      />
      <NativeChatNewChatSendNotice control={control} />
    </div>
  )
}
export const running = defineFixture({ width: 640, render: () => <Surface state="supported" /> })
export const pending = defineFixture({ width: 640, render: () => <Surface state="pending" /> })
export const ambiguous = defineFixture({ width: 640, render: () => <Surface state="ambiguous" /> })
export const refused = defineFixture({ width: 640, render: () => <Surface state="refused" /> })
export const oldHost = defineFixture({ width: 360, render: () => <Surface state="unsupported" /> })
export const unknownHost = defineFixture({ width: 360, render: () => <Surface state="unknown" /> })
