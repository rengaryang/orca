import { defineFixture } from '../../../component-fixtures/component-fixture'
import { NativeChatComposerPane } from './NativeChatComposerPane'
import type { NativeChatStructuredComposerTransport } from './submit/native-chat-structured-composer-transport'
import { updateNativeChatComposerDraft } from '../drafts/native-chat-composer-draft-store'

const scope = 'agent-session:seeded-desktop-bot'
const refuse = () => {
  throw new Error('Fixture must not send provider messages')
}
const transport: NativeChatStructuredComposerTransport = {
  capturePresentation: () => () => true,
  newChat: {
    capability: 'supported',
    pending: false,
    unknown: false,
    retry: refuse,
    send: refuse
  },
  send: refuse,
  dispatchCommand: refuse,
  optionsSurface: {
    getSnapshot: () => [],
    setOption: refuse,
    invokeAction: refuse,
    subscribe: () => () => {}
  },
  optionSnapshot: [],
  onError: refuse,
  runtime: 'local',
  runtimeEnvironmentId: null,
  sessionId: 'seeded-desktop-bot'
}

function Surface({
  accepted = false,
  capability = 'supported'
}: {
  accepted?: boolean
  capability?: 'supported' | 'unsupported'
}) {
  return (
    <div className="native-chat-appearance bg-background text-chat-foreground p-4 space-y-3">
      <h2 className="text-sm font-medium">
        {accepted ? 'Accepted Bot sidechat · Done' : 'Bot Home · Idle'}
      </h2>
      {accepted ? <p className="text-sm">Release checklist accepted.</p> : null}
      <NativeChatComposerPane
        terminalTabId="seeded-desktop-bot"
        paneKey={scope}
        draftScopeKey={scope}
        targetPtyId={null}
        agent="pi"
        isWorking={false}
        structuredTransport={{ ...transport, newChat: { ...transport.newChat!, capability } }}
      />
    </div>
  )
}

const setup = () => {
  updateNativeChatComposerDraft(
    scope,
    { text: 'Review the release checklist', images: [] },
    'immediate'
  )
}
const paint = () => {
  const { promise, resolve } = Promise.withResolvers<void>()
  requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  return promise
}
const discover = async (frame: HTMLElement) => {
  await paint()
  let button = [...frame.querySelectorAll<HTMLButtonElement>('button')].find(
    (entry) =>
      entry.textContent === 'New chat & send' &&
      entry.getBoundingClientRect().width > 0 &&
      !entry.closest('[inert]')
  )
  if (!button) {
    frame.querySelector<HTMLButtonElement>('[aria-label="More chat controls"]')?.click()
    await paint()
    button = [...document.querySelectorAll<HTMLButtonElement>('button')].find(
      (entry) => entry.textContent === 'New chat & send' && !entry.closest('[inert]')
    )
  }
  if (!button || button.disabled || button.getBoundingClientRect().width === 0) {
    throw new Error('Desktop New chat & send is not discoverable and enabled')
  }
}

export const idleHome = defineFixture({
  width: 640,
  setup,
  render: () => <Surface />,
  interact: discover
})
export const acceptedSidechat = defineFixture({
  width: 640,
  setup,
  render: () => <Surface accepted />,
  interact: discover
})
export const narrowIdleHome = defineFixture({
  width: 320,
  setup,
  render: () => <Surface />,
  interact: discover
})
export const narrowAcceptedSidechat = defineFixture({
  width: 320,
  setup,
  render: () => <Surface accepted />,
  interact: discover
})

export const legacyRemoteHome = defineFixture({
  width: 640,
  setup,
  render: () => <Surface capability="unsupported" />,
  interact: async (frame) => {
    await paint()
    const button = [...frame.querySelectorAll<HTMLButtonElement>('button')].find(
      (entry) => entry.textContent === 'New chat & send' && !entry.closest('[inert]')
    )
    if (!button || !button.disabled || button.getBoundingClientRect().width === 0) {
      throw new Error('Legacy remote New chat must remain discoverable and fail closed')
    }
    if (!frame.textContent?.includes('Update or reconnect the host.')) {
      throw new Error('Legacy remote must explain the required host upgrade')
    }
  }
})
