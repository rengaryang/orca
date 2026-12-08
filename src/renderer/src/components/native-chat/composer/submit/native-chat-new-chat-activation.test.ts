// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest'
import { activateNativeChatAcceptedNewChat } from './native-chat-new-chat-activation'
import { createBotNewChatSubmission } from './native-chat-bot-new-chat-submission'

const activation = vi.hoisted(() => vi.fn(async () => true))
vi.mock('@/lib/agent-session/open/activate-ai-vault-structured-session', () => ({
  activateAiVaultStructuredSession: activation
}))
vi.mock('@/lib/bot-catalog', () => ({ refreshBotHost: vi.fn(async () => {}) }))

it('activates admitted offline placeholder in the captured teammate workspace and target for initial send and reconciliation', async () => {
  const scope = {
    workspaceId: 'person:teammate-workspace',
    target: { kind: 'environment' as const, environmentId: 'teammate-view-host' }
  }
  const submission = createBotNewChatSubmission({
    sessionId: 'request-uuid',
    clientMessageId: 'first-message',
    clientOperationId: '1796698487398-12345678123442348234123456789abc',
    submit: async () => ({ sessionId: 'shared-new-placeholder', messageOutcome: 'accepted' }),
    consume: (outcome) => {
      void activateNativeChatAcceptedNewChat(scope, outcome.sessionId)
    },
    release: () => {}
  })
  await submission.run()
  await activateNativeChatAcceptedNewChat(scope, 'shared-new-recovered')
  expect(activation.mock.calls).toEqual([
    [
      {
        structuredSession: {
          workspaceId: 'person:teammate-workspace',
          sessionId: 'shared-new-placeholder'
        }
      },
      undefined,
      { kind: 'environment', environmentId: 'teammate-view-host' }
    ],
    [
      {
        structuredSession: {
          workspaceId: 'person:teammate-workspace',
          sessionId: 'shared-new-recovered'
        }
      },
      undefined,
      { kind: 'environment', environmentId: 'teammate-view-host' }
    ]
  ])
})
