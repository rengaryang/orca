import { describe, expect, it } from 'vitest'
import { botNewChatSendAvailability } from './native-chat-bot-new-chat-availability'

describe('running Bot first-message admission', () => {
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

  it('refuses pending images, empty drafts, editing, idle chats and non-Bots', () => {
    const input = {
      bot: true,
      working: true,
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
    expect(botNewChatSendAvailability({ ...input, working: false }).visible).toBe(false)
    expect(botNewChatSendAvailability({ ...input, bot: false }).visible).toBe(false)
  })
})
