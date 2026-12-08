import { describe, expect, it } from 'vitest'
import { BotSessionStart } from './bots-params'

const request = {
  botId: 'bot',
  messageStart: {
    sessionId: 'session',
    clientOperationId: '1796698800000-0123456789abcdef0123456789abcdef'
  },
  message: {
    clientMessageId: 'message',
    body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text: 'hello' }] }
  }
}

describe('Bot first-message security boundary', () => {
  it('preserves user body and stable identities while retaining empty starts', () => {
    expect(BotSessionStart.parse(request)).toEqual(request)
    expect(BotSessionStart.parse({ botId: 'bot' })).toEqual({ botId: 'bot' })
  })

  it('rejects missing identities and forged provider or automation metadata', () => {
    expect(BotSessionStart.safeParse({ ...request, messageStart: undefined }).success).toBe(false)
    expect(BotSessionStart.safeParse({ ...request, message: undefined }).success).toBe(false)
    expect(
      BotSessionStart.safeParse({
        ...request,
        messageStart: { ...request.messageStart, clientOperationId: 'random-uuid' }
      }).success
    ).toBe(false)
    for (const extra of [{ role: 'assistant' }, { origin: 'bot' }, { run: { id: 'run' } }]) {
      expect(
        BotSessionStart.safeParse({
          ...request,
          message: { ...request.message, body: { ...request.message.body, ...extra } }
        }).success
      ).toBe(false)
    }
    expect(
      BotSessionStart.safeParse({
        ...request,
        message: { ...request.message, run: { id: 'run' } }
      }).success
    ).toBe(false)
  })
})
