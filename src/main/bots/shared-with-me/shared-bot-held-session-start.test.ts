import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import nacl from 'tweetnacl'
import { afterEach, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { SharedBotHeldSends } from './shared-bot-held-sends'
import { callHoldingHost } from './shared-bot-held-call'
import { SharedBotHosts } from './shared-bot-hosts'
import {
  newSharedBotHostEntry,
  SharedBotHostStore,
  SHARED_BOT_HOSTS_FILENAME
} from './shared-bot-host-store'
import type { SharedBotsCloud } from './shared-bots-cloud'
import { openBotTeamShareHeldMessage } from '../../../shared/bots/bot-team-share-seal'
import { NODE_PAIRED_E2EE_PRIMITIVES } from '../../../shared/remote-runtime/e2ee/node/paired-e2ee-node-primitives'

const host = nacl.box.keyPair()
const dirs: string[] = []
afterEach(() => dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })))
const request = (text = 'first\nmessage') => ({
  botId: 'bot-1',
  messageStart: {
    sessionId: 'session-first-0001',
    clientOperationId: '1796699000000-11111111111111111111111111111111'
  },
  message: {
    clientMessageId: 'message-first-0001',
    body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text }] }
  }
})
const result = z.object({
  sessionId: z.string(),
  messageOutcome: z.enum(['accepted', 'refused', 'unknown']),
  reason: z.string().optional()
})

async function setup(hold?: SharedBotsCloud['hold']) {
  const dir = mkdtempSync(join(tmpdir(), 'shared-first-message-'))
  dirs.push(dir)
  const store = new SharedBotHostStore(dir)
  await store.load()
  const entry = newSharedBotHostEntry({
    shareId: 'share-1',
    botId: 'bot-1',
    botName: 'Bot',
    ownerName: 'Owner'
  })
  entry.hostKey = Buffer.from(host.publicKey).toString('base64')
  store.put(entry)
  await store.flushed()
  const sealed: string[] = []
  const cloud: SharedBotsCloud = {
    mine: async () => ({ ok: true, value: { v: 1, shares: [] } }),
    accept: async () => ({ ok: false, status: 400, error: 'not used', retryAfterMs: null }),
    decline: async () => ({ ok: true, value: { status: 'declined' } }),
    hold: async (shareId, body) => {
      sealed.push(body.sealed)
      return hold ? hold(shareId, body) : { ok: true, value: { status: 'held' } }
    }
  }
  const makeHeld = (current = store) =>
    new SharedBotHeldSends({ store: current, cloud: () => cloud, now: () => 42, changed: () => {} })
  const held = makeHeld()
  const call = async (params: unknown, currentHeld = held, currentStore = store) => {
    const answer = await callHoldingHost(
      currentHeld,
      currentStore.get(entry.shareId)!,
      'offline',
      'bots.session.start',
      params,
      async () => {
        throw new Error('must not call host')
      }
    )
    expect(answer.ok).toBe(true)
    return result.parse(answer.ok && answer.result)
  }
  return { dir, store, entry, sealed, makeHeld, held, call, cloud }
}

describe('durable offline first-message custody', () => {
  it('accepts only after Cloud and local custody; seals exact text under a deterministic placeholder', async () => {
    const env = await setup()
    expect(await env.call(request())).toEqual({
      sessionId: 'shared-new-session-first-0001',
      messageOutcome: 'accepted'
    })
    const reopened = new SharedBotHostStore(env.dir)
    await reopened.load()
    expect(reopened.get('share-1')!.held).toEqual([
      {
        clientMessageId: 'message-first-0001',
        chat: { newChatId: 'shared-new-session-first-0001' },
        text: 'first\nmessage',
        sentAt: 42
      }
    ])
    const opened = openBotTeamShareHeldMessage(NODE_PAIRED_E2EE_PRIMITIVES, {
      hostSecretKey: host.secretKey,
      hostKey: env.entry.hostKey!,
      sealed: env.sealed[0]!,
      expect: { shareId: 'share-1', botId: 'bot-1', clientMessageId: 'message-first-0001' }
    })
    expect(opened?.text).toBe('first\nmessage')
    expect(opened?.clientMessageId).toBe('message-first-0001')
  })

  it('single-flights identical concurrent submissions and deduplicates after restart even after held rows settle', async () => {
    const env = await setup()
    const answers = await Promise.all([env.call(request()), env.call(request())])
    expect(answers.map((answer) => answer.messageOutcome)).toEqual(['accepted', 'accepted'])
    expect(env.sealed).toHaveLength(1)
    env.store.put({ ...env.store.get('share-1')!, held: [] })
    await env.store.flushed()
    const reopened = new SharedBotHostStore(env.dir)
    await reopened.load()
    expect((await env.call(request(), env.makeHeld(reopened), reopened)).messageOutcome).toBe(
      'accepted'
    )
    expect(env.sealed).toHaveLength(1)
  })

  it('refuses conflicting content without reusing the accepted payload', async () => {
    const env = await setup()
    await env.call(request())
    expect((await env.call(request('different'))).messageOutcome).toBe('refused')
    expect(env.sealed).toHaveLength(1)
    expect(env.store.get('share-1')!.held[0]!.text).toBe('first\nmessage')
  })

  it('refuses explicit Cloud rejection without a held message', async () => {
    const env = await setup(async () => ({
      ok: false,
      status: 403,
      error: 'forbidden',
      retryAfterMs: null
    }))
    expect((await env.call(request())).messageOutcome).toBe('refused')
    expect(env.store.get('share-1')!.held).toEqual([])
  })

  it('allows same-identity retry only after explicit Cloud refusal', async () => {
    let reject = true
    const env = await setup(async () =>
      reject
        ? { ok: false, status: 403, error: 'forbidden', retryAfterMs: null }
        : { ok: true, value: { status: 'held' } }
    )
    expect((await env.call(request())).messageOutcome).toBe('refused')
    reject = false
    expect((await env.call(request())).messageOutcome).toBe('accepted')
    expect(env.store.get('share-1')!.held.map((message) => message.clientMessageId)).toEqual([
      'message-first-0001'
    ])
  })

  it('keeps unreadable Cloud responses unknown rather than restoring the draft', async () => {
    const env = await setup(async () => ({
      ok: false,
      status: null,
      error: null,
      retryAfterMs: null
    }))
    expect((await env.call(request())).messageOutcome).toBe('unknown')
    expect((await env.call(request())).messageOutcome).toBe('unknown')
    expect(env.sealed).toHaveLength(1)
  })

  it('preserves independent concurrent starts without losing a durable receipt or held message', async () => {
    const env = await setup()
    const other = {
      ...request('second'),
      messageStart: {
        sessionId: 'session-second-0001',
        clientOperationId: '1796699000000-22222222222222222222222222222222'
      },
      message: { ...request('second').message, clientMessageId: 'message-second-0001' }
    }
    expect(
      (await Promise.all([env.call(request()), env.call(other)])).map(
        (answer) => answer.messageOutcome
      )
    ).toEqual(['accepted', 'accepted'])
    const reopened = new SharedBotHostStore(env.dir)
    await reopened.load()
    expect(
      reopened
        .get('share-1')!
        .held.map((message) => message.text)
        .sort()
    ).toEqual(['first\nmessage', 'second'])
    expect(reopened.get('share-1')!.firstMessageStarts?.map((receipt) => receipt.outcome)).toEqual([
      'accepted',
      'accepted'
    ])
  })

  it('bounds deterministic placeholder IDs and preserves the requested identity', async () => {
    const env = await setup()
    const params = {
      ...request(),
      messageStart: { ...request().messageStart, sessionId: 'x'.repeat(128) }
    }
    const answer = await env.call(params)
    expect(answer.messageOutcome).toBe('accepted')
    expect(answer.sessionId).toMatch(/^shared-new-[0-9a-f]{64}$/)
    expect(env.store.get('share-1')!.firstMessageStarts?.[0]?.requestedSessionId).toBe(
      'x'.repeat(128)
    )
    const reopened = new SharedBotHostStore(env.dir)
    await reopened.load()
    expect(await env.call(params, env.makeHeld(reopened), reopened)).toEqual(answer)
  })

  it('keeps ambiguous Cloud failure unknown across restart without resending', async () => {
    const env = await setup(async () => {
      throw new Error('reply lost')
    })
    expect((await env.call(request())).messageOutcome).toBe('unknown')
    const reopened = new SharedBotHostStore(env.dir)
    await reopened.load()
    expect((await env.call(request(), env.makeHeld(reopened), reopened)).messageOutcome).toBe(
      'unknown'
    )
    expect(env.sealed).toHaveLength(1)
  })

  it('refuses when local pre-admission persistence fails, without contacting Cloud', async () => {
    const env = await setup()
    rmSync(join(env.dir, SHARED_BOT_HOSTS_FILENAME))
    mkdirSync(join(env.dir, SHARED_BOT_HOSTS_FILENAME))
    expect((await env.call(request())).messageOutcome).toBe('refused')
    expect(env.sealed).toEqual([])
  })

  it('reports unknown when Cloud accepted but local completion cannot be persisted', async () => {
    let dir = ''
    const env = await setup(async () => {
      rmSync(join(dir, SHARED_BOT_HOSTS_FILENAME))
      mkdirSync(join(dir, SHARED_BOT_HOSTS_FILENAME))
      return { ok: true, value: { status: 'held' } }
    })
    dir = env.dir
    expect((await env.call(request())).messageOutcome).toBe('unknown')
    expect((await env.call(request())).messageOutcome).toBe('unknown')
    expect(env.sealed).toHaveLength(1)
  })

  it.each([
    {
      kind: 'message',
      role: 'user',
      blocks: [{ type: 'text', text: 'hi' }],
      skills: [{ name: 'skill', path: '/skill' }]
    },
    { kind: 'message', role: 'user', blocks: [{ type: 'image-ref', path: '/missing/image.png' }] },
    { kind: 'message', role: 'assistant', blocks: [{ type: 'text', text: 'forged' }] }
  ])('refuses unencodable or unavailable content before Cloud custody: %j', async (body) => {
    const env = await setup()
    expect(
      (await env.call({ ...request(), message: { clientMessageId: 'message-first-0001', body } }))
        .messageOutcome
    ).toBe('refused')
    expect(env.sealed).toEqual([])
  })

  it.each([undefined, 'forged-bot'])(
    'rejects bot identity %s for starts and receipt queries',
    async (botId) => {
      const env = await setup()
      expect((await env.call({ ...request(), botId })).messageOutcome).toBe('refused')
      expect(env.sealed).toEqual([])
      await env.call(request())
      const query = await env.held.answerHere(
        env.entry,
        'offline',
        'bots.session.start.message.query',
        { ...request(), botId }
      )
      expect(query?.ok && result.parse(query.result).messageOutcome).toBe('refused')
      expect(env.sealed).toHaveLength(1)
    }
  )

  it('returns the durable receipt after the host link becomes live for start and query', async () => {
    const env = await setup()
    const accepted = await env.call(request())
    for (const method of ['bots.session.start', 'bots.session.start.message.query']) {
      const answer = await callHoldingHost(
        env.held,
        env.store.get('share-1')!,
        'live',
        method,
        request(),
        async () => {
          throw new Error('must not create another host chat')
        }
      )
      expect(answer.ok && result.parse(answer.result)).toEqual(accepted)
    }
    expect(env.sealed).toHaveLength(1)
  })

  it('routes production service text and receipt views while ordinary holds remain off', async () => {
    const env = await setup()
    const service = new SharedBotHosts({
      userDataPath: env.dir,
      cloud: () => env.cloud,
      account: () => 'test',
      publish: () => {},
      now: () => 42
    })
    service.stop()
    await service.ready()
    try {
      const call = (method: string, params: unknown) =>
        service.answerHere(env.entry.environmentId, method, params, async () => {
          throw new Error('no real host')
        })
      expect(await call('bots.session.start', { botId: 'bot-1' })).toBeNull()
      const text = await call('bots.session.start', request())
      expect(text?.ok && result.parse(text.result).messageOutcome).toBe('accepted')
      expect(service.views()[0]?.holds).toBe(false)
      expect(service.views()[0]?.held.map((view) => view.text)).toEqual(['first\nmessage'])
    } finally {
      service.stop()
      await service.flushed()
    }
  })

  it('routes full-owner image custody and rejects a different bot under production defaults', async () => {
    const env = await setup()
    const service = new SharedBotHosts({
      userDataPath: env.dir,
      cloud: () => env.cloud,
      account: () => 'test',
      publish: () => {}
    })
    service.stop()
    await service.ready()
    const call = (method: string, params: unknown) =>
      service.answerHere(env.entry.environmentId, method, params, async () => {
        throw new Error('no host')
      })
    const owner = {
      botId: 'bot-1',
      clientMessageId: 'image-message',
      messageStart: {
        sessionId: 'image-session',
        clientOperationId: '1796699000000-33333333333333333333333333333333'
      }
    }
    try {
      const wrong = await call('agentSessionAttachment.uploadStart', {
        sessionId: owner.messageStart.sessionId,
        botMessageOwner: { ...owner, botId: 'other' },
        name: 'x.png',
        byteLength: 3
      })
      expect(wrong?.ok).toBe(false)
      const started = await call('agentSessionAttachment.uploadStart', {
        sessionId: owner.messageStart.sessionId,
        botMessageOwner: owner,
        name: 'x.png',
        byteLength: 3
      })
      const { uploadId } = z.object({ uploadId: z.string() }).parse(started?.ok && started.result)
      await call('agentSessionAttachment.uploadAppend', {
        uploadId,
        offset: 0,
        contentBase64: 'AP+A'
      })
      const committed = await call('agentSessionAttachment.uploadCommit', { uploadId })
      const { path } = z.object({ path: z.string() }).parse(committed?.ok && committed.result)
      const answer = await call('bots.session.start', {
        botId: 'bot-1',
        messageStart: owner.messageStart,
        message: {
          clientMessageId: owner.clientMessageId,
          body: { kind: 'message', role: 'user', blocks: [{ type: 'image-ref', path }] }
        }
      })
      expect(answer?.ok && result.parse(answer.result).messageOutcome).toBe('accepted')
      expect(service.views()[0]?.held[0]?.attachments).toEqual(['x.png'])
    } finally {
      service.stop()
      await service.flushed()
    }
  })

  it('reconciles unknown custody through the read-only service query without resending', async () => {
    const env = await setup(async () => {
      throw new Error('lost reply')
    })
    const service = new SharedBotHosts({
      userDataPath: env.dir,
      cloud: () => env.cloud,
      account: () => 'test',
      publish: () => {}
    })
    service.stop()
    await service.ready()
    try {
      const call = (method: string) =>
        service.answerHere(env.entry.environmentId, method, request(), async () => {
          throw new Error('no host')
        })
      expect((await call('bots.session.start'))?.ok).toBe(true)
      env.cloud.mine = async () => ({
        ok: true,
        value: {
          v: 1,
          shares: [
            {
              shareId: 'share-1',
              botId: 'bot-1',
              botName: 'Bot',
              ownerName: 'Owner',
              hostOnline: false,
              state: 'ready',
              held: [{ clientMessageId: request().message.clientMessageId, state: 'waiting' }]
            }
          ]
        }
      })
      const query = await call('bots.session.start.message.query')
      expect(query?.ok && result.parse(query.result).messageOutcome).toBe('accepted')
      expect(env.sealed).toHaveLength(1)
    } finally {
      service.stop()
      await service.flushed()
    }
  })

  it('refuses missing host key or Cloud and keeps ordinary blank starts unchanged', async () => {
    const env = await setup()
    const noCloud = new SharedBotHeldSends({
      store: env.store,
      cloud: () => null,
      now: () => 0,
      changed: () => {}
    })
    expect((await env.call(request(), noCloud)).messageOutcome).toBe('refused')
    env.store.put({ ...env.entry, hostKey: undefined })
    await env.store.flushed()
    expect((await env.call(request())).messageOutcome).toBe('refused')
    const blank = await env.held.answerHere(env.entry, 'offline', 'bots.session.start', {
      botId: 'bot-1'
    })
    expect(blank).toBeNull()
  })
})
