import { expect, it } from 'vitest'
import { BotSessionStart } from './bots-params'

it('keeps a user first message and its images while refusing forged provider or automation content', () => {
  const message = {
    clientMessageId: 'first-message',
    body: {
      kind: 'message',
      role: 'user',
      blocks: [
        { type: 'text', text: 'review this' },
        { type: 'image-ref', path: '/ready.png' }
      ]
    }
  }
  expect(BotSessionStart.parse({ botId: 'bot-one', agent: 'codex', message })).toEqual({
    botId: 'bot-one',
    agent: 'codex',
    message
  })
  for (const body of [
    { ...message.body, role: 'assistant' },
    { ...message.body, origin: 'automation-run' },
    {
      ...message.body,
      blocks: [{ type: 'image-ref', path: '/ready.png', url: 'https://example.test/image' }]
    }
  ]) {
    expect(
      BotSessionStart.safeParse({ botId: 'bot-one', message: { ...message, body } }).success
    ).toBe(false)
  }
})
