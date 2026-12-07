import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import nacl from 'tweetnacl'
import { afterEach, expect, it, vi } from 'vitest'
import { z } from 'zod'
import type * as SharedBotHostsModule from '../../../shared/bots/shared-bot-hosts'
import { SharedBotHeldSends } from './shared-bot-held-sends'
import { callHoldingHost } from './shared-bot-held-call'
import { SharedBotHostStore, newSharedBotHostEntry } from './shared-bot-host-store'
import type { SharedBotsCloud } from './shared-bots-cloud'
import type { ConnectorShareHoldRequest } from '../../../shared/connector-share-contract'
import { openBotTeamShareHeldMessage } from '../../../shared/bots/bot-team-share-seal'
import { NODE_PAIRED_E2EE_PRIMITIVES } from '../../../shared/remote-runtime/e2ee/node/paired-e2ee-node-primitives'
import { isSharedBotNewChatId, SHARED_BOT_HOST_ERRORS } from '../../../shared/bots/shared-bot-hosts'

vi.mock('../../../shared/bots/shared-bot-hosts', async (importOriginal) => ({
  ...(await importOriginal<typeof SharedBotHostsModule>()),
  SHARED_HOSTS_HOLD_WHILE_AWAY: true
}))

const dirs: string[] = []
afterEach(() => {
  dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }))
})

async function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'shared-first-message-'))
  dirs.push(dir)
  const store = new SharedBotHostStore(dir)
  await store.load()
  const host = nacl.box.keyPair()
  const hostKey = Buffer.from(host.publicKey).toString('base64')
  const entry = {
    ...newSharedBotHostEntry({
      shareId: 'share-1',
      botId: 'bot-1',
      botName: 'Ivy',
      ownerName: 'Owner'
    }),
    hostKey
  }
  store.put(entry)
  const sealed: ConnectorShareHoldRequest[] = []
  let refuses = false
  const cloud: SharedBotsCloud = {
    mine: async () => ({ ok: false, status: 503, error: 'offline', retryAfterMs: null }),
    accept: async () => ({ ok: false, status: 503, error: 'offline', retryAfterMs: null }),
    decline: async () => ({ ok: false, status: 503, error: 'offline', retryAfterMs: null }),
    hold: async (_shareId, request) => {
      if (refuses) {
        return { ok: false, status: 503, error: 'offline', retryAfterMs: null }
      }
      sealed.push(request)
      return { ok: true, value: { status: 'held' } }
    }
  }
  const held = new SharedBotHeldSends({
    store,
    cloud: () => cloud,
    now: () => 1000,
    changed: () => {}
  })
  const relay = vi.fn(async () => ({
    id: 'relay',
    ok: true as const,
    result: { sessionId: 'live-chat' }
  }))
  const call = (method: string, params: unknown) =>
    callHoldingHost(held, store.get(entry.shareId)!, 'unpaired', method, params, relay)
  const upload = await call('agentSessionAttachment.uploadStart', {
    sessionId: 'source-chat',
    name: 'shot.png',
    byteLength: 4
  })
  if (!upload.ok) {
    throw new Error('upload refused')
  }
  const uploadId = z.object({ uploadId: z.string() }).parse(upload.result).uploadId
  await call('agentSessionAttachment.uploadAppend', {
    uploadId,
    offset: 0,
    contentBase64: 'AQIDBA=='
  })
  const committed = await call('agentSessionAttachment.uploadCommit', { uploadId })
  if (!committed.ok) {
    throw new Error('commit refused')
  }
  const path = z.object({ path: z.string() }).parse(committed.result).path
  const params = {
    botId: 'bot-1',
    message: {
      clientMessageId: 'first-message',
      body: {
        kind: 'message',
        role: 'user',
        blocks: [
          { type: 'text', text: 'Review this image' },
          { type: 'image-ref', path }
        ]
      }
    }
  }
  const open = (index: number) =>
    openBotTeamShareHeldMessage(NODE_PAIRED_E2EE_PRIMITIVES, {
      hostSecretKey: host.secretKey,
      hostKey,
      sealed: sealed[index]!.sealed,
      expect: {
        shareId: entry.shareId,
        botId: entry.botId,
        clientMessageId: sealed[index]!.clientMessageId
      }
    })
  return {
    held,
    store,
    dir,
    entry,
    relay,
    call,
    params,
    sealed,
    open,
    refuse: (value: boolean) => {
      refuses = value
    }
  }
}

it('returns an offline new-chat placeholder only after sealing its first text and image for recovery', async () => {
  const f = await fixture()
  const answer = await f.call('bots.session.start', f.params)
  expect(answer.ok).toBe(true)
  const sessionId = answer.ok
    ? z.object({ sessionId: z.string() }).parse(answer.result).sessionId
    : ''
  expect(isSharedBotNewChatId(sessionId)).toBe(true)
  expect(f.relay).not.toHaveBeenCalled()
  expect(f.open(0)).toMatchObject({
    chat: { newChatId: sessionId },
    clientMessageId: 'first-message',
    text: 'Review this image',
    attachments: [{ name: 'shot.png', contentBase64: 'AQIDBA==' }]
  })
  expect(f.store.get(f.entry.shareId)?.held).toMatchObject([
    {
      chat: { newChatId: sessionId },
      text: 'Review this image',
      attachments: [{ name: 'shot.png', contentBase64: 'AQIDBA==' }]
    }
  ])
  const restored = new SharedBotHostStore(f.dir)
  await restored.load()
  expect(restored.get(f.entry.shareId)?.held).toEqual(f.store.get(f.entry.shareId)?.held)
  expect(await f.call('bots.session.start', f.params)).toEqual(answer)
  expect(f.sealed).toHaveLength(1)
  // A host refusal can be retried from the held record after its upload lease is released.
  f.held.applyMine([
    {
      shareId: 'share-1',
      botId: 'bot-1',
      botName: 'Ivy',
      ownerName: 'Owner',
      state: 'ready',
      hostOnline: true,
      held: [{ clientMessageId: 'first-message', state: 'not_sent' }]
    }
  ])
  expect(await f.held.sendAgain(f.store.get(f.entry.shareId)!, 'first-message')).toBe(true)
  expect(f.open(1)).toMatchObject({
    chat: { newChatId: sessionId },
    text: 'Review this image',
    attachments: [{ name: 'shot.png', contentBase64: 'AQIDBA==' }]
  })
  expect(f.sealed[1]!.clientMessageId).not.toBe('first-message')
})

it('does not admit a first message on failed cloud handoff and keeps the upload for retry', async () => {
  const f = await fixture()
  f.refuse(true)
  const refused = await f.call('bots.session.start', f.params)
  expect(refused.ok).toBe(false)
  expect(f.store.get(f.entry.shareId)?.held).toEqual([])
  f.refuse(false)
  expect((await f.call('bots.session.start', f.params)).ok).toBe(true)
  expect(f.open(0)?.attachments).toEqual([{ name: 'shot.png', contentBase64: 'AQIDBA==' }])
})

it('coalesces concurrent first-message starts into one held chat', async () => {
  const f = await fixture()
  const [first, second] = await Promise.all([
    f.call('bots.session.start', f.params),
    f.call('bots.session.start', f.params)
  ])
  expect(first.ok).toBe(true)
  expect(second).toEqual(first)
  expect(f.sealed).toHaveLength(1)
  expect(f.store.get(f.entry.shareId)?.held).toHaveLength(1)
})

it('fails closed for unavailable image bytes instead of returning an empty placeholder', async () => {
  const f = await fixture()
  const answer = await f.call('bots.session.start', {
    ...f.params,
    message: {
      ...f.params.message,
      body: {
        kind: 'message',
        role: 'user',
        blocks: [
          { type: 'text', text: 'Keep me' },
          { type: 'image-ref', path: '/host-only/image.png' }
        ]
      }
    }
  })
  expect(answer.ok ? null : answer.error.code).toBe(SHARED_BOT_HOST_ERRORS.offline)
  expect(f.sealed).toEqual([])
  expect(f.store.get(f.entry.shareId)?.held).toEqual([])
})

it('leaves live first-message creation on the host unchanged', async () => {
  const f = await fixture()
  const answer = await callHoldingHost(
    f.held,
    f.entry,
    'live',
    'bots.session.start',
    f.params,
    f.relay
  )
  expect(answer.ok ? answer.result : null).toEqual({ sessionId: 'live-chat' })
  expect(f.relay).toHaveBeenCalledWith('bots.session.start', f.params)
  expect(f.sealed).toEqual([])
})
