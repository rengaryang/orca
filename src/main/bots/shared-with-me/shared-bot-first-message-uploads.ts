import { randomUUID } from 'node:crypto'
import {
  BotSessionStartAttachmentOwnerSchema,
  type BotSessionStartAttachmentOwner
} from '../../../shared/bots/bot-session-start-message'
import {
  AttachmentUploadStartParams,
  AttachmentUploadAppendParams,
  AttachmentUploadIdParams
} from '../../../shared/rpc-contract/structured-agent-session/agent-session-attachment-params'
import { MAX_HELD_MESSAGE_CHARS } from '../../../shared/connector-share-contract'
import {
  sharedBotHostKey,
  type SharedBotHostEntry,
  type SharedBotHostStore
} from './shared-bot-host-store'
import type { SharedBotFirstMessageUpload } from './shared-bot-held-store-schema'
import { SHARED_BOT_UPLOAD_METHODS } from './shared-bot-held-uploads'
import type { SharedBotLink } from './shared-bot-pairing'

export class SharedBotFirstMessageUploads {
  constructor(private readonly store: SharedBotHostStore) {}

  private key(owner: BotSessionStartAttachmentOwner): string {
    return JSON.stringify(owner)
  }

  routes(shareId: string, method: string, params: unknown): boolean {
    if (!SHARED_BOT_UPLOAD_METHODS.has(method) || typeof params !== 'object' || params === null) {
      return false
    }
    if (method === 'agentSessionAttachment.uploadStart') {
      const start = AttachmentUploadStartParams.safeParse(params)
      return start.success && 'sessionId' in start.data && start.data.botMessageOwner !== undefined
    }
    return (
      'uploadId' in params &&
      this.store
        .get(shareId)
        ?.firstMessageUploads?.some((row) => row.uploadId === params.uploadId) === true
    )
  }

  async call(
    entry: SharedBotHostEntry,
    link: SharedBotLink,
    method: string,
    params: unknown,
    cloudAvailable: boolean
  ) {
    if (!this.routes(entry.shareId, method, params)) {
      return null
    }
    if (link === 'live' && method === 'agentSessionAttachment.uploadStart') {
      const start = AttachmentUploadStartParams.parse(params)
      const owner = 'sessionId' in start ? start.botMessageOwner : undefined
      if (
        !owner ||
        !this.store
          .get(entry.shareId)
          ?.firstMessageUploads?.some((row) => this.key(row.owner) === this.key(owner))
      ) {
        return null
      }
    }
    let result: unknown = {}
    try {
      await this.store.updateDurably(entry.shareId, (current) => {
        if (!current) {
          throw new Error('Shared agent removed')
        }
        const rows = current.firstMessageUploads ?? []
        if (method === 'agentSessionAttachment.uploadStart') {
          const start = AttachmentUploadStartParams.parse(params)
          if (!('sessionId' in start) || !start.botMessageOwner) {
            throw new Error('Missing message owner')
          }
          if (start.botMessageOwner.botId !== current.botId) {
            throw new Error('Upload bot does not match share')
          }
          if (start.byteLength > Math.floor((MAX_HELD_MESSAGE_CHARS * 3) / 4)) {
            throw new Error('Attachment too large to hold')
          }
          const same = rows.filter(
            (row) => this.key(row.owner) === this.key(start.botMessageOwner!)
          )
          const existing = same.find((row) => row.name === start.name)
          if (!existing && (link === 'live' || !sharedBotHostKey(current) || !cloudAvailable)) {
            throw new Error('Offline custody unavailable')
          }
          if (existing && existing.byteLength !== start.byteLength) {
            throw new Error('Upload payload conflict')
          }
          const row: SharedBotFirstMessageUpload = existing ?? {
            uploadId: randomUUID(),
            owner: start.botMessageOwner,
            name: start.name,
            byteLength: start.byteLength,
            contentBase64: ''
          }
          result = { uploadId: row.uploadId }
          return { ...current, firstMessageUploads: existing ? rows : [...rows, row] }
        }
        const { uploadId } = AttachmentUploadIdParams.parse(
          method === 'agentSessionAttachment.uploadAppend'
            ? { uploadId: AttachmentUploadAppendParams.parse(params).uploadId }
            : params
        )
        const row = rows.find((candidate) => candidate.uploadId === uploadId)
        if (!row || row.owner.botId !== current.botId) {
          throw new Error('Unknown upload owner')
        }
        if (method === 'agentSessionAttachment.uploadAbort') {
          return { ...current, firstMessageUploads: rows.filter((candidate) => candidate !== row) }
        }
        let next = row
        if (method === 'agentSessionAttachment.uploadAppend') {
          const append = AttachmentUploadAppendParams.parse(params)
          const previous = Buffer.from(row.contentBase64, 'base64')
          const chunk = Buffer.from(append.contentBase64, 'base64')
          if (
            append.offset < previous.length &&
            previous.subarray(append.offset, append.offset + chunk.length).equals(chunk)
          ) {
            return current
          }
          if (
            row.path ||
            append.offset !== previous.length ||
            previous.length + chunk.length > row.byteLength
          ) {
            throw new Error('Attachment chunk conflict')
          }
          next = { ...row, contentBase64: Buffer.concat([previous, chunk]).toString('base64') }
        } else {
          if (Buffer.from(row.contentBase64, 'base64').length !== row.byteLength) {
            throw new Error('Attachment incomplete')
          }
          next = { ...row, path: row.path ?? `shared-held-attachment:${row.uploadId}` }
          result = { path: next.path, name: next.name, byteLength: next.byteLength }
        }
        return {
          ...current,
          firstMessageUploads: rows.map((candidate) => (candidate === row ? next : candidate))
        }
      })
      return { id: method, ok: true as const, result, _meta: { runtimeId: entry.environmentId } }
    } catch (error) {
      return {
        id: method,
        ok: false as const,
        error: {
          code: 'invalid_argument',
          message: error instanceof Error ? error.message : 'Upload persistence failed'
        }
      }
    }
  }

  read(shareId: string, botId: string, clientMessageId: string, identity: unknown, path: string) {
    const owner = BotSessionStartAttachmentOwnerSchema.parse({
      botId,
      clientMessageId,
      messageStart: identity
    })
    const row = this.store
      .get(shareId)
      ?.firstMessageUploads?.find(
        (candidate) => candidate.path === path && this.key(candidate.owner) === this.key(owner)
      )
    return row ? { name: row.name, contentBase64: row.contentBase64 } : null
  }

  async release(
    shareId: string,
    owner: BotSessionStartAttachmentOwner,
    paths: string[]
  ): Promise<void> {
    await this.store.updateDurably(shareId, (current) => {
      if (!current) {
        throw new Error('Shared agent removed')
      }
      return {
        ...current,
        firstMessageUploads: (current.firstMessageUploads ?? []).filter(
          (row) => !paths.includes(row.path ?? '') || this.key(row.owner) !== this.key(owner)
        )
      }
    })
  }
}
