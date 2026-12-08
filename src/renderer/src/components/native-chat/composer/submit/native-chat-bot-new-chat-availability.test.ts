import { describe, expect, it } from 'vitest'
import { botNewChatSendAvailability } from './native-chat-bot-new-chat-availability'

describe('desktop Bot first-message admission', () => {
  it('requires support from the actual resolved target, never another host or create-message support', () => {
    const input = {
      bot: true,
      working: true,
      editing: false,
      text: 'hello',
      images: [],
      pending: false
    }
    expect(botNewChatSendAvailability({ ...input, capability: 'unknown' })).toEqual({
      visible: false,
      disabled: true
    })
    expect(botNewChatSendAvailability({ ...input, capability: 'unsupported' })).toEqual({
      visible: false,
      disabled: true
    })
    expect(botNewChatSendAvailability({ ...input, capability: 'supported' })).toEqual({
      visible: true,
      disabled: false
    })
  })

  it.each(['Idle', 'Done'])('admits a supported %s Bot draft without a running turn', () => {
    expect(
      botNewChatSendAvailability({
        bot: true,
        working: false,
        editing: false,
        text: 'Review the release checklist',
        images: [],
        pending: false,
        capability: 'supported'
      })
    ).toEqual({ visible: true, disabled: false })
  })

  it.each([true, false])('fails closed for invalid drafts and non-Bots (working=%s)', (working) => {
    const input = {
      bot: true,
      working,
      editing: false,
      text: 'hello',
      images: [],
      pending: false,
      capability: 'supported' as const
    }
    expect(botNewChatSendAvailability({ ...input, images: [{ pending: true }] }).disabled).toBe(
      true
    )
    expect(botNewChatSendAvailability({ ...input, pending: true }).disabled).toBe(true)
    expect(botNewChatSendAvailability({ ...input, text: '' }).visible).toBe(false)
    expect(
      botNewChatSendAvailability({ ...input, text: '', images: [{ pending: false }] }).visible
    ).toBe(true)
    expect(botNewChatSendAvailability({ ...input, editing: true }).visible).toBe(false)
    expect(botNewChatSendAvailability({ ...input, bot: false }).visible).toBe(false)
  })
})
