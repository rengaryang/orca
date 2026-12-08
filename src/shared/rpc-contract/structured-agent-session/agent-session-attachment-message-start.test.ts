import { expect, it } from 'vitest'
import { AttachmentUploadStartParams } from './agent-session-attachment-params'

it('binds new Bot message uploads to their stable new session owner', () => {
  const messageStart = {
    sessionId: 'new-session',
    clientOperationId: '1796698800000-0123456789abcdef0123456789abcdef'
  }
  const botMessageOwner = { botId: 'bot', clientMessageId: 'message', messageStart }
  const params = { sessionId: 'new-session', botMessageOwner, name: 'image.png', byteLength: 10 }
  expect(AttachmentUploadStartParams.parse(params)).toEqual(params)
  expect(
    AttachmentUploadStartParams.parse({ sessionId: 'ordinary', name: 'a.txt', byteLength: 1 })
  ).toEqual({ sessionId: 'ordinary', name: 'a.txt', byteLength: 1 })
  expect(
    AttachmentUploadStartParams.safeParse({ ...params, sessionId: 'source-session' }).success
  ).toBe(false)
  expect(
    AttachmentUploadStartParams.safeParse({
      ...params,
      botMessageOwner: { ...botMessageOwner, workspaceId: 'forged' }
    }).success
  ).toBe(false)
  expect(
    AttachmentUploadStartParams.safeParse({
      ...params,
      botMessageOwner: {
        ...botMessageOwner,
        messageStart: { ...messageStart, clientOperationId: 'invalid' }
      }
    }).success
  ).toBe(false)
})
