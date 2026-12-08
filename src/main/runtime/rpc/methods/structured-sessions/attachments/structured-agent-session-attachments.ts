import {
  SHARE_BY_ATTACHMENT,
  SHARE_BY_ATTACHMENT_UPLOAD,
  SHARE_SELF
} from '../../../../../../shared/bots/bot-share-rpc-methods'
// Store client chat attachments on this host under the structured-session gate, separate from session-host access.
// Negotiate attachments.v1; older hosts return method_not_found.

import { defineMethod, defineStreamingMethod, type RpcContext } from '../../../core'
import {
  requireInstalledStructuredHost,
  structuredCallerFor
} from '../creation/structured-agent-session-gate'
import {
  AttachmentReadParams,
  AttachmentTextReadParams,
  AttachmentUploadAppendParams,
  AttachmentUploadIdParams,
  AttachmentUploadStartParams
} from '../../../../../../shared/rpc-contract/structured-agent-session/agent-session-attachment-params'
import type { AttachmentUploadStartParams as AttachmentUploadStartParamsType } from '../../../../../../shared/rpc-contract/structured-agent-session/agent-session-attachment-params'
import { remoteFileContentBudget } from '../../files/files-remote-content-budget'
import type { AgentSessionAttachmentStore } from '../../../../../native-chat/agent-session-attachments/agent-session-attachment-store'
import { getAgentSessionAttachmentStore } from '../../../../../native-chat/agent-session-attachments/agent-session-attachment-store-registry'
import { receiveAttachmentUploadStream } from '../../../../../native-chat/agent-session-attachments/agent-session-attachment-upload-stream-receiver'
import { AGENT_SESSION_ATTACHMENT_STREAM_METHOD } from '../../../../../../shared/agent-session/agent-session-attachment-upload-stream'
import { ownerActor } from '../../bots-items-owner-person'
import { resolveItem } from '../../bots-items-write-support'
import { botShareScopeOf } from '../../../../../bots/team-share/bot-share-chats'
import { botSharedWithAccount } from '../../../../../bots/team-share/bot-share-access'
import { BOTS_SESSION_START_MESSAGE_RUNTIME_CAPABILITY } from '../../../../../../shared/bots/bot-session-start-message'

function botMessageUploadOwnerKey(
  owner: NonNullable<AttachmentUploadStartParamsType['botMessageOwner']>,
  name: string
): string {
  return JSON.stringify([owner.botId, owner.clientMessageId, owner.messageStart, name])
}

async function requireStore(
  ctx: RpcContext
): Promise<{ store: AgentSessionAttachmentStore; callerKey: string }> {
  await requireInstalledStructuredHost(ctx)
  const store = getAgentSessionAttachmentStore()
  if (!store) {
    throw new Error('Chat attachments are not available on this host')
  }
  return { store, callerKey: structuredCallerFor(ctx).callerKey }
}

export const STRUCTURED_AGENT_SESSION_ATTACHMENT_METHODS = [
  defineMethod({
    name: 'agentSessionAttachment.readTextChunk',
    permission: 'workspace',
    share: SHARE_BY_ATTACHMENT,
    params: AttachmentTextReadParams,
    handler: async (params, ctx) => {
      const { store } = await requireStore(ctx)
      return store.readTextChunk(params, remoteFileContentBudget(ctx.clientKind, ctx.requestId))
    }
  }),
  defineMethod({
    name: 'agentSessionAttachment.uploadStart',
    permission: 'workspace',
    share: SHARE_BY_ATTACHMENT_UPLOAD,
    params: AttachmentUploadStartParams,
    handler: async (params, ctx) => {
      if (
        'sessionId' in params &&
        params.botMessageOwner &&
        ctx.clientKind !== undefined &&
        !ctx.clientCapabilities?.includes(BOTS_SESSION_START_MESSAGE_RUNTIME_CAPABILITY)
      ) {
        throw new Error('Bot message uploads are not supported by this client')
      }
      if ('sessionId' in params && params.botMessageOwner) {
        const bot = ctx.runtime.bots
          .list()
          .find((entry) => entry.id === params.botMessageOwner.botId)
        const share = botShareScopeOf(ctx)
        if (!bot || (share && !botSharedWithAccount(ctx.runtime.bots.list(), share))) {
          throw new Error('Bot message upload owner is not available')
        }
        const { store, callerKey } = await requireStore(ctx)
        return store.startBotMessageUpload({
          callerKey,
          sessionId: params.sessionId,
          botMessageOwnerKey: botMessageUploadOwnerKey(params.botMessageOwner, params.name),
          name: params.name,
          byteLength: params.byteLength
        })
      }
      if ('item' in params) {
        ownerActor(ctx)
        const { runtime } = ctx
        const item = await resolveItem(runtime.botItems.store(), params.item)
        if (!runtime.bots.list().some((bot) => bot.id === item.ownerBotId)) {
          throw new Error('The bot that owns this item is gone')
        }
        const { store, callerKey } = await requireStore(ctx)
        return store.stageUpload({ callerKey, name: params.name, byteLength: params.byteLength })
      }
      const { store, callerKey } = await requireStore(ctx)
      return store.startUpload({ callerKey, ...params })
    }
  }),
  defineMethod({
    name: 'agentSessionAttachment.uploadAppend',
    permission: 'workspace',
    share: SHARE_SELF,
    params: AttachmentUploadAppendParams,
    handler: async (params, ctx) => {
      const { store, callerKey } = await requireStore(ctx)
      return store.appendChunk({ callerKey, ...params })
    }
  }),
  defineMethod({
    name: 'agentSessionAttachment.uploadCommit',
    permission: 'workspace',
    share: SHARE_SELF,
    params: AttachmentUploadIdParams,
    handler: async (params, ctx) => {
      const { store, callerKey } = await requireStore(ctx)
      return store.commitUpload({ callerKey, uploadId: params.uploadId })
    }
  }),
  defineStreamingMethod({
    name: AGENT_SESSION_ATTACHMENT_STREAM_METHOD,
    permission: 'workspace',
    share: SHARE_SELF,
    params: AttachmentUploadIdParams,
    handler: async ({ uploadId }, ctx, emit) => {
      const { registerBinaryMessageHandler, signal } = ctx
      if (!registerBinaryMessageHandler) {
        throw new Error('Uploading an attachment needs a binary connection.')
      }
      const { store, callerKey } = await requireStore(ctx)
      await receiveAttachmentUploadStream(
        store,
        { uploadId, callerKey },
        {
          emit,
          registerBinaryMessageHandler,
          signal
        }
      )
    }
  }),
  defineMethod({
    name: 'agentSessionAttachment.uploadAbort',
    permission: 'workspace',
    share: SHARE_SELF,
    params: AttachmentUploadIdParams,
    handler: async (params, ctx) => {
      const { store, callerKey } = await requireStore(ctx)
      return store.abortUpload({ callerKey, uploadId: params.uploadId })
    }
  }),
  defineMethod({
    name: 'agentSessionAttachment.read',
    permission: 'workspace',
    share: SHARE_BY_ATTACHMENT,
    params: AttachmentReadParams,
    handler: async (params, ctx) => {
      const { store } = await requireStore(ctx)
      // Bound remote replies or outbound-budget overflow closes the socket.
      return store.readPreview(params.path, remoteFileContentBudget(ctx.clientKind, ctx.requestId))
    }
  })
]
