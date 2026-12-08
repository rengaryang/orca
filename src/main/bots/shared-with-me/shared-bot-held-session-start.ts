import { createHash } from 'node:crypto'
import type { z } from 'zod'
import {
  BotSessionStartMessage,
  BotSessionStartMessageIdentity,
  type BotSessionStartMessageOutcome
} from '../../../shared/bots/bot-session-start-message'
import { newSharedBotChatId } from '../../../shared/bots/shared-bot-hosts'
import { handOffSharedBotMessage } from './shared-bot-hand-off'
import {
  sharedBotHostKey,
  type SharedBotFirstMessageStart,
  type SharedBotHostEntry,
  type SharedBotHostStore
} from './shared-bot-host-store'
import type { SharedBotsCloud } from './shared-bots-cloud'
import type { SharedBotHeldAttachment } from './shared-bot-held-uploads'

type Content = { text: string; attachments: SharedBotHeldAttachment[]; paths: string[] }
type Start = {
  message: z.infer<typeof BotSessionStartMessage>
  messageStart: z.infer<typeof BotSessionStartMessageIdentity>
}

const placeholder = (sessionId: string) =>
  newSharedBotChatId(
    sessionId.length <= 117 ? sessionId : createHash('sha256').update(sessionId).digest('hex')
  )

export class SharedBotHeldSessionStarts {
  private readonly flights = new Map<
    string,
    { fingerprint: string; result: Promise<BotSessionStartMessageOutcome> }
  >()

  constructor(
    private readonly deps: {
      store: SharedBotHostStore
      cloud: () => SharedBotsCloud | null
      now: () => number
      content: (entry: SharedBotHostEntry, start: Start) => Content | null
      accepted: (
        entry: SharedBotHostEntry,
        message: SharedBotFirstMessageStart,
        paths: string[]
      ) => void
    }
  ) {}

  owns(entry: SharedBotHostEntry, params: unknown): boolean {
    if (typeof params !== 'object' || params === null || !('message' in params)) {
      return false
    }
    const message = BotSessionStartMessage.safeParse(params.message)
    if (!message.success) {
      return false
    }
    const current = this.deps.store.get(entry.shareId)
    if (
      current?.firstMessageStarts?.some(
        (row) => row.clientMessageId === message.data.clientMessageId
      )
    ) {
      return true
    }
    const identity =
      'messageStart' in params
        ? BotSessionStartMessageIdentity.safeParse(params.messageStart)
        : null
    return (
      identity?.success === true &&
      current?.firstMessageUploads?.some(
        (row) =>
          row.path !== undefined &&
          row.owner.botId === entry.botId &&
          row.owner.clientMessageId === message.data.clientMessageId &&
          row.owner.messageStart.sessionId === identity.data.sessionId &&
          row.owner.messageStart.clientOperationId === identity.data.clientOperationId &&
          message.data.body.blocks.some(
            (block) => block.type === 'image-ref' && block.path === row.path
          )
      ) === true
    )
  }

  async start(
    entry: SharedBotHostEntry,
    params: unknown,
    queryOnly = false
  ): Promise<BotSessionStartMessageOutcome> {
    const raw =
      typeof params === 'object' && params !== null ? (params as Record<string, unknown>) : {}
    const identity = BotSessionStartMessageIdentity.safeParse(raw.messageStart)
    const message = BotSessionStartMessage.safeParse(raw.message)
    const sessionId = placeholder(identity.data?.sessionId ?? '')
    const refused = (reason: string): BotSessionStartMessageOutcome => ({
      sessionId,
      messageOutcome: 'refused',
      reason
    })
    if (raw.botId !== entry.botId) {
      return refused('First-message bot does not match this share')
    }
    if (!identity.success || !message.success) {
      return refused('Invalid first-message start')
    }
    if (message.data.body.skills || raw.agent !== undefined) {
      return refused('Held messages cannot encode skills or agent selection')
    }
    const start: Start = { message: message.data, messageStart: identity.data }
    const fingerprint = createHash('sha256').update(JSON.stringify(start)).digest('hex')
    const key = JSON.stringify([entry.shareId, start.message.clientMessageId])
    const flight = this.flights.get(key)
    if (flight) {
      return flight.fingerprint === fingerprint
        ? flight.result
        : refused('First-message payload conflict')
    }
    const current = this.deps.store.get(entry.shareId)
    const receipt = current?.firstMessageStarts?.find(
      (row) => row.clientMessageId === start.message.clientMessageId
    )
    if (receipt) {
      if (receipt.payloadFingerprint !== fingerprint) {
        return refused('First-message payload conflict')
      }
      if (receipt.outcome !== 'refused') {
        if (receipt.outcome === 'unknown') {
          await this.reconcile(current ?? entry)
        }
        return this.outcome(
          this.deps.store
            .get(entry.shareId)
            ?.firstMessageStarts?.find((row) => row.clientMessageId === receipt.clientMessageId) ??
            receipt
        )
      }
    } else if (current?.held.some((row) => row.clientMessageId === start.message.clientMessageId)) {
      return refused('First-message id already belongs to another held message')
    }
    if (queryOnly) {
      return { sessionId, messageOutcome: 'unknown', reason: 'No durable first-message receipt' }
    }
    const content = this.deps.content(entry, start)
    if (!content) {
      return refused('Held message image is unavailable or content is unsupported')
    }
    const hostKey = sharedBotHostKey(entry)
    const cloud = this.deps.cloud()
    if (!hostKey || !cloud) {
      return refused('Shared host key or Cloud is unavailable')
    }
    const operation = this.admit(entry, start, fingerprint, content, cloud, hostKey)
    this.flights.set(key, { fingerprint, result: operation })
    try {
      return await operation
    } finally {
      this.flights.delete(key)
    }
  }

  async reconcile(entry: SharedBotHostEntry): Promise<void> {
    if (!entry.firstMessageStarts?.some((row) => row.outcome === 'unknown')) {
      return
    }
    try {
      const answer = await this.deps.cloud()?.mine()
      if (!answer?.ok) {
        return
      }
      const share = answer.value.shares.find((row) => row.shareId === entry.shareId)
      if (!share) {
        return
      }
      await this.deps.store.updateDurably(entry.shareId, (current) => {
        if (!current) {
          throw new Error('Shared agent removed')
        }
        const confirmed = (current.firstMessageStarts ?? []).filter(
          (row) =>
            row.outcome === 'unknown' &&
            row.held &&
            share.held.some((held) => held.clientMessageId === row.clientMessageId)
        )
        return {
          ...current,
          firstMessageStarts: (current.firstMessageStarts ?? []).map((row) =>
            confirmed.includes(row) ? { ...row, outcome: 'accepted', reason: undefined } : row
          ),
          held: [
            ...current.held,
            ...confirmed
              .filter(
                (row) => !current.held.some((held) => held.clientMessageId === row.clientMessageId)
              )
              .map((row) => row.held!)
          ]
        }
      })
    } catch {}
  }

  private outcome(receipt: SharedBotFirstMessageStart): BotSessionStartMessageOutcome {
    return {
      sessionId: receipt.sessionId,
      messageOutcome: receipt.outcome,
      ...(receipt.reason ? { reason: receipt.reason } : {})
    }
  }

  private async admit(
    entry: SharedBotHostEntry,
    start: Start,
    fingerprint: string,
    content: Content,
    cloud: SharedBotsCloud,
    hostKey: string
  ): Promise<BotSessionStartMessageOutcome> {
    const sessionId = placeholder(start.messageStart.sessionId)
    const pending: SharedBotFirstMessageStart = {
      clientMessageId: start.message.clientMessageId,
      sessionId,
      requestedSessionId: start.messageStart.sessionId,
      clientOperationId: start.messageStart.clientOperationId,
      payloadFingerprint: fingerprint,
      outcome: 'unknown',
      reason: 'Cloud custody is unconfirmed',
      held: {
        clientMessageId: start.message.clientMessageId,
        chat: { newChatId: sessionId },
        text: content.text,
        ...(content.attachments.length ? { attachments: content.attachments } : {}),
        sentAt: this.deps.now()
      }
    }
    const save = (receipt: SharedBotFirstMessageStart, admitted = false) =>
      this.deps.store.updateDurably(entry.shareId, (current) => {
        if (!current) {
          throw new Error('Shared agent was removed')
        }
        return {
          ...current,
          firstMessageStarts: [
            ...(current.firstMessageStarts ?? []).filter(
              (row) => row.clientMessageId !== receipt.clientMessageId
            ),
            receipt
          ],
          ...(admitted
            ? {
                held: [
                  ...current.held.filter((row) => row.clientMessageId !== receipt.clientMessageId),
                  receipt.held!
                ],
                firstMessageUploads: (current.firstMessageUploads ?? []).filter(
                  (upload) =>
                    upload.owner.clientMessageId !== receipt.clientMessageId ||
                    upload.owner.botId !== current.botId ||
                    upload.owner.messageStart.sessionId !== receipt.requestedSessionId ||
                    upload.owner.messageStart.clientOperationId !== receipt.clientOperationId
                )
              }
            : {})
        }
      })
    let cloudMayHaveAccepted = false
    try {
      const handed = await handOffSharedBotMessage(
        cloud,
        entry,
        hostKey,
        {
          chat: pending.held!.chat,
          clientMessageId: pending.clientMessageId,
          text: content.text,
          attachments: content.attachments,
          sentAt: pending.held!.sentAt
        },
        async () => {
          await save(pending)
          cloudMayHaveAccepted = true
        }
      )
      if (handed.kind === 'held') {
        const accepted = {
          ...pending,
          outcome: 'accepted' as const,
          reason: undefined,
          held: handed.held
        }
        await save(accepted, true)
        this.deps.accepted(entry, accepted, content.paths)
        return this.outcome(accepted)
      }
      if (handed.kind === 'too-large') {
        return { sessionId, messageOutcome: 'refused', reason: 'Message is too large to hold' }
      }
      const definite =
        handed.failure.status !== null &&
        handed.failure.status >= 400 &&
        handed.failure.status < 500 &&
        handed.failure.status !== 408
      if (definite) {
        cloudMayHaveAccepted = false
      }
      if (!definite) {
        return this.outcome(pending)
      }
      const rejected = {
        ...pending,
        outcome: 'refused' as const,
        reason: handed.failure.error ?? 'Cloud refused the message'
      }
      await save(rejected)
      return this.outcome(rejected)
    } catch {
      return {
        sessionId,
        messageOutcome: cloudMayHaveAccepted ? 'unknown' : 'refused',
        reason: cloudMayHaveAccepted
          ? 'Cloud custody or local durability is unconfirmed'
          : 'Could not prepare durable held message'
      }
    }
  }
}
