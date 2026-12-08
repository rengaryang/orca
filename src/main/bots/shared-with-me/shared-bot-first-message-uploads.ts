import {
  BotSessionStartAttachmentOwnerSchema,
  type BotSessionStartAttachmentOwner
} from '../../../shared/bots/bot-session-start-message'
import { AttachmentUploadStartParams } from '../../../shared/rpc-contract/structured-agent-session/agent-session-attachment-params'
import { sharedBotHostKey, type SharedBotHostEntry } from './shared-bot-host-store'
import { SharedBotHeldUploads, SHARED_BOT_UPLOAD_METHODS } from './shared-bot-held-uploads'
import type { SharedBotLink } from './shared-bot-pairing'

export class SharedBotFirstMessageUploads {
  private readonly uploads = new Map<string, SharedBotHeldUploads>()
  private readonly owners = new Map<
    string,
    { shareId: string; owner: BotSessionStartAttachmentOwner }
  >()

  private key(shareId: string, owner: unknown): string | null {
    const parsed = BotSessionStartAttachmentOwnerSchema.safeParse(owner)
    return parsed.success ? JSON.stringify([shareId, parsed.data]) : null
  }

  routes(shareId: string, method: string, params: unknown): boolean {
    if (!SHARED_BOT_UPLOAD_METHODS.has(method) || typeof params !== 'object' || params === null) {
      return false
    }
    if (method === 'agentSessionAttachment.uploadStart') {
      const start = AttachmentUploadStartParams.safeParse(params)
      return (
        start.success &&
        'sessionId' in start.data &&
        this.key(shareId, start.data.botMessageOwner) !== null
      )
    }
    return (
      'uploadId' in params &&
      typeof params.uploadId === 'string' &&
      this.owners.get(params.uploadId)?.shareId === shareId
    )
  }

  call(
    entry: SharedBotHostEntry,
    link: SharedBotLink,
    method: string,
    params: unknown,
    cloudAvailable: boolean
  ) {
    if (!this.routes(entry.shareId, method, params)) {
      return null
    }
    const raw = params as Record<string, unknown>
    const existing = typeof raw.uploadId === 'string' ? this.owners.get(raw.uploadId) : undefined
    const start =
      method === 'agentSessionAttachment.uploadStart'
        ? AttachmentUploadStartParams.parse(params)
        : null
    const owner =
      start && 'sessionId' in start
        ? BotSessionStartAttachmentOwnerSchema.parse(start.botMessageOwner)
        : existing!.owner
    if (owner.botId !== entry.botId) {
      return null
    }
    const key = this.key(entry.shareId, owner)!
    if (
      method === 'agentSessionAttachment.uploadStart' &&
      (link === 'live' || !sharedBotHostKey(entry) || !cloudAvailable)
    ) {
      return null
    }
    let uploads = this.uploads.get(key)
    if (!uploads) {
      uploads = new SharedBotHeldUploads()
      this.uploads.set(key, uploads)
    }
    const answer = uploads.call(method, params, entry.ownerName)
    if (
      answer.ok &&
      method === 'agentSessionAttachment.uploadStart' &&
      typeof answer.result === 'object' &&
      answer.result !== null &&
      'uploadId' in answer.result &&
      typeof answer.result.uploadId === 'string'
    ) {
      this.owners.set(answer.result.uploadId, { shareId: entry.shareId, owner })
    }
    return answer
  }

  read(shareId: string, botId: string, clientMessageId: string, identity: unknown, path: string) {
    const key = this.key(shareId, { botId, clientMessageId, messageStart: identity })
    return key ? (this.uploads.get(key)?.read(path) ?? null) : null
  }

  release(shareId: string, owner: BotSessionStartAttachmentOwner, paths: string[]) {
    const key = this.key(shareId, owner)
    if (key) {
      this.uploads.get(key)?.release(paths)
    }
  }
}
