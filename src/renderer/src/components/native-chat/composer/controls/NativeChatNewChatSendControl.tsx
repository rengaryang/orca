import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type { NativeChatStructuredComposerTransport } from '../submit/native-chat-structured-composer-transport'

type NewChat = NonNullable<NativeChatStructuredComposerTransport['newChat']>
export function NativeChatNewChatSendButton({
  control,
  disabled,
  onSend
}: {
  control: NewChat
  disabled?: boolean
  onSend?: () => void
}) {
  const t = useTranslate()
  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      disabled={disabled || control.capability !== 'supported'}
      onMouseDown={(event) => event.preventDefault()}
      onClick={(event) => {
        if (event.detail <= 1) {
          onSend?.()
        }
      }}
    >
      {control.pending && !control.unknown ? <Loader2 className="size-4 animate-spin" /> : null}
      {t('components.native-chat.composer.newChatSend', 'New chat & send')}
    </Button>
  )
}

export function NativeChatNewChatSendNotice({ control }: { control?: NewChat }) {
  const t = useTranslate()
  const text = control?.unknown
    ? (control.reason ??
      t(
        'components.native-chat.composer.newChatUnknown',
        'Admission is unknown. Check the same submission; do not send it again.'
      ))
    : control && control.capability !== 'supported'
      ? t(
          'components.native-chat.composer.newChatUnsupported',
          'New chat & send requires verified support on this Bot host. Update or reconnect the host.'
        )
      : null
  if (!text) {
    return null
  }
  return (
    <div className="text-xs text-chat-foreground-faint" role="status">
      {text}
      {control?.unknown ? (
        <Button variant="link" size="sm" onClick={control.retry}>
          {t('components.native-chat.composer.checkNewChat', 'Check submission')}
        </Button>
      ) : null}
      {control?.unknown && control.replay ? (
        <Button variant="link" size="sm" onClick={control.replay}>
          {t('components.native-chat.composer.retryNewChat', 'Retry same submission')}
        </Button>
      ) : null}
    </div>
  )
}
