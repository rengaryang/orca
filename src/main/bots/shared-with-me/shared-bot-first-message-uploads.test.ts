import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import nacl from 'tweetnacl'
import { SharedBotHostStore, newSharedBotHostEntry } from './shared-bot-host-store'
import { SharedBotHeldSends } from './shared-bot-held-sends'
import type { SharedBotsCloud } from './shared-bots-cloud'

const dirs: string[] = []
afterEach(() => dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })))

it('restores owner-bound upload bytes after restart and removes staging atomically after Cloud admission', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'first-upload-restart-'))
  dirs.push(dir)
  let store = new SharedBotHostStore(dir)
  await store.load()
  const entry = newSharedBotHostEntry({
    shareId: 'share',
    botId: 'bot',
    botName: 'Bot',
    ownerName: 'Owner'
  })
  entry.hostKey = Buffer.from(nacl.box.keyPair().publicKey).toString('base64')
  await store.putDurably(entry)
  const owner = {
    botId: 'bot',
    clientMessageId: 'message',
    messageStart: {
      sessionId: 'session-0001',
      clientOperationId: '1796699000000-33333333333333333333333333333333'
    }
  }
  const cloud: SharedBotsCloud = {
    mine: async () => ({ ok: true, value: { v: 1, shares: [] } }),
    accept: async () => ({ ok: false, status: 403, error: 'unused', retryAfterMs: null }),
    decline: async () => ({ ok: true, value: { status: 'declined' } }),
    hold: async () => ({ ok: true, value: { status: 'held' } })
  }
  let held = new SharedBotHeldSends({ store, cloud: () => cloud, now: () => 42, changed: () => {} })
  const call = async (method: string, params: unknown) => {
    const answer = await held.answerHere(store.get('share')!, 'offline', method, params)
    if (!answer?.ok) throw new Error('upload refused')
    return answer.result as Record<string, unknown>
  }
  const start = {
    sessionId: owner.messageStart.sessionId,
    botMessageOwner: owner,
    name: 'image.png',
    byteLength: 3
  }
  const { uploadId } = await call('agentSessionAttachment.uploadStart', start)
  await call('agentSessionAttachment.uploadAppend', { uploadId, offset: 0, contentBase64: 'AP+A' })
  store = new SharedBotHostStore(dir)
  await store.load()
  held = new SharedBotHeldSends({ store, cloud: () => cloud, now: () => 42, changed: () => {} })
  expect(await call('agentSessionAttachment.uploadStart', start)).toEqual({ uploadId })
  await call('agentSessionAttachment.uploadAppend', { uploadId, offset: 0, contentBase64: 'AP+A' })
  const { path } = await call('agentSessionAttachment.uploadCommit', { uploadId })
  const wrong = await held.answerHere(store.get('share')!, 'offline', 'bots.session.start', {
    botId: 'bot',
    messageStart: owner.messageStart,
    message: {
      clientMessageId: 'forged',
      body: { kind: 'message', role: 'user', blocks: [{ type: 'image-ref', path }] }
    }
  })
  expect(wrong?.ok && (wrong.result as { messageOutcome: string }).messageOutcome).toBe('refused')
  const reopened = new SharedBotHostStore(dir)
  await reopened.load()
  store = reopened
  held = new SharedBotHeldSends({ store, cloud: () => cloud, now: () => 42, changed: () => {} })
  const accepted = await call('bots.session.start', {
    botId: 'bot',
    messageStart: owner.messageStart,
    message: {
      clientMessageId: owner.clientMessageId,
      body: { kind: 'message', role: 'user', blocks: [{ type: 'image-ref', path }] }
    }
  })
  expect(accepted.messageOutcome).toBe('accepted')
  const final = new SharedBotHostStore(dir)
  await final.load()
  expect(final.get('share')?.firstMessageUploads).toEqual([])
  expect(final.get('share')?.held[0]?.attachments).toEqual([
    { name: 'image.png', contentBase64: 'AP+A' }
  ])
})
