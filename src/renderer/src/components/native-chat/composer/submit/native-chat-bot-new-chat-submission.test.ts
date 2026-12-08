import { describe, expect, it } from 'vitest'
import { createBotNewChatSubmission } from './native-chat-bot-new-chat-submission'

describe('Bot first-message custody', () => {
  it('keeps ambiguous custody and replays only on explicit retry with the original identities', async () => {
    const calls: unknown[] = []
    let attempt = 0
    let consumed = 0
    let released = 0
    const submission = createBotNewChatSubmission({
      sessionId: 'new-session',
      clientOperationId: '1796698487398-12345678123442348234123456789abc',
      clientMessageId: 'first-message',
      submit: async (identity) => {
        calls.push(identity)
        if (attempt++ === 0) {
          throw new Error('response lost')
        }
        return { sessionId: 'new-session', messageOutcome: 'accepted' }
      },
      consume: () => {
        consumed++
      },
      release: () => {
        released++
      }
    })
    await submission.run()
    expect(submission.state).toBe('unknown')
    expect(consumed).toBe(0)
    expect(released).toBe(0)
    await submission.run()
    expect(calls).toHaveLength(1)
    await submission.retry()
    expect(calls).toEqual([
      {
        sessionId: 'new-session',
        clientOperationId: '1796698487398-12345678123442348234123456789abc',
        clientMessageId: 'first-message'
      },
      {
        sessionId: 'new-session',
        clientOperationId: '1796698487398-12345678123442348234123456789abc',
        clientMessageId: 'first-message'
      }
    ])
    expect(submission.state).toBe('accepted')
    expect(consumed).toBe(1)
    expect(released).toBe(1)
  })

  it('single-flights a double press and releases a definite refusal without consuming edits', async () => {
    const { promise, resolve } = Promise.withResolvers<{
      sessionId: string
      messageOutcome: 'refused'
      reason: string
    }>()
    let calls = 0
    let consumed = false
    let released = false
    const submission = createBotNewChatSubmission({
      sessionId: 'new-session',
      clientOperationId: '1796698487398-12345678123442348234123456789abc',
      clientMessageId: 'first-message',
      submit: () => {
        calls++
        return promise
      },
      consume: () => {
        consumed = true
      },
      release: () => {
        released = true
      }
    })
    const first = submission.run()
    const second = submission.run()
    expect(calls).toBe(1)
    resolve({ sessionId: 'new-session', messageOutcome: 'refused', reason: 'not admitted' })
    await Promise.all([first, second])
    expect(submission.state).toBe('refused')
    expect(submission.reason).toBe('not admitted')
    expect(consumed).toBe(false)
    expect(released).toBe(true)
  })

  it('hands accepted placeholder custody to its admitted session while preserving requested replay identity', async () => {
    let opened = ''
    const submission = createBotNewChatSubmission({
      sessionId: 'requested-session',
      clientOperationId: '1796698487398-12345678123442348234123456789abc',
      clientMessageId: 'first-message',
      submit: async (identity) => {
        expect(identity.sessionId).toBe('requested-session')
        return { sessionId: 'shared-new-placeholder', messageOutcome: 'accepted' }
      },
      consume: (outcome) => {
        opened = outcome.sessionId
      },
      release: () => {}
    })
    await submission.run()
    expect(opened).toBe('shared-new-placeholder')
    expect((await submission.run()).sessionId).toBe('shared-new-placeholder')
  })
})
