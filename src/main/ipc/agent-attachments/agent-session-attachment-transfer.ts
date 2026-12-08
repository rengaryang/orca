import {
  agentSessionAttachmentUploadDestination,
  base64DecodedByteLength,
  type AgentSessionAttachmentUploadCommitResult,
  type AgentSessionAttachmentUploadStartResult,
  type AgentSessionAttachmentUploadTarget
} from '../../../shared/agent-session/agent-session-attachments'
import {
  AGENT_SESSION_ATTACHMENT_UPLOAD_PIPELINE_WINDOW,
  attachmentUploadTimeoutMs,
  createAttachmentChunkPipeline,
  type AttachmentBatchSlotGate
} from '../../../shared/agent-session/agent-session-attachment-upload-pipeline'
import {
  streamAgentSessionAttachmentUpload,
  type AttachmentUploadBody
} from './agent-session-attachment-upload-stream-client'
import type { BotSessionStartAttachmentOwner } from '../../../shared/bots/bot-session-start-message'
export type UploadContext = AgentSessionAttachmentUploadTarget & {
  userDataPath: string
  signal?: AbortSignal
  onProgress?: (progress: { sourcePath: string; sentBytes: number; totalBytes: number }) => void
}
export const ATTACHMENT_CALL_TIMEOUT_MS = 30_000
export type AgentSessionAttachmentCallOptions = {
  abort?: boolean
  timeoutMs?: number
  signal?: AbortSignal
  onDispatched?: () => void
}

/** One `agentSessionAttachment.*` call on the store's host; `abort` is the cleanup call, sent even
 *  after the transfer's signal fired. */
export type AgentSessionAttachmentCall = (
  method: string,
  params: unknown,
  options?: AgentSessionAttachmentCallOptions
) => Promise<unknown>
export type AttachmentUploadOptions = {
  signal?: AbortSignal
  pipelinedChunks?: boolean
  streamedUpload?: UploadContext
  slotGate?: AttachmentBatchSlotGate
  onProgress?: (sentBytes: number, totalBytes: number) => void
  botMessageOwner?: BotSessionStartAttachmentOwner
}
/** Abort failed transfers so the server frees their slots and part files. */
export async function uploadAttachment(
  call: AgentSessionAttachmentCall,
  sessionId: string,
  file: { name: string; byteLength: number },
  writeBody: AttachmentUploadBody,
  options?: AttachmentUploadOptions
): Promise<AgentSessionAttachmentUploadCommitResult> {
  const concurrentBatch = Boolean(options?.slotGate)
  const windowSize = options?.pipelinedChunks ? AGENT_SESSION_ATTACHMENT_UPLOAD_PIPELINE_WINDOW : 1
  const appendTimeoutMs = attachmentUploadTimeoutMs(ATTACHMENT_CALL_TIMEOUT_MS, {
    windowSize,
    concurrentBatch
  })
  const controlTimeoutMs = concurrentBatch ? appendTimeoutMs : ATTACHMENT_CALL_TIMEOUT_MS
  const startUpload = async () =>
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: uploadStart's handler returns this shape.
    (await call(
      'agentSessionAttachment.uploadStart',
      {
        ...agentSessionAttachmentUploadDestination(sessionId),
        ...(options?.botMessageOwner ? { botMessageOwner: options.botMessageOwner } : {}),
        ...file
      },
      { timeoutMs: controlTimeoutMs }
    )) as AgentSessionAttachmentUploadStartResult
  const { uploadId } = await (options?.slotGate
    ? options.slotGate.acquire(startUpload, options.signal)
    : startUpload())
  let ackedBytes = 0
  options?.onProgress?.(0, file.byteLength)
  const pipeline = options?.streamedUpload
    ? undefined
    : createAttachmentChunkPipeline(
        async (contentBase64, offset, onDispatched, chunkSignal) => {
          await call(
            'agentSessionAttachment.uploadAppend',
            { uploadId, offset, contentBase64 },
            { timeoutMs: appendTimeoutMs, signal: chunkSignal, onDispatched }
          )
          ackedBytes = Math.min(
            file.byteLength,
            ackedBytes + base64DecodedByteLength(contentBase64)
          )
          options?.onProgress?.(ackedBytes, file.byteLength)
        },
        windowSize,
        options?.signal
      )
  try {
    if (options?.streamedUpload) {
      await streamAgentSessionAttachmentUpload(
        options.streamedUpload,
        uploadId,
        file.byteLength,
        writeBody,
        options.onProgress ? (written) => options.onProgress?.(written, file.byteLength) : undefined
      )
    } else if (pipeline) {
      await writeBody(
        (bytes, offset) => pipeline.push(bytes.toString('base64'), offset),
        options?.signal
      )
      await pipeline.flush()
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: uploadCommit's handler returns this shape.
    return (await call(
      'agentSessionAttachment.uploadCommit',
      { uploadId },
      { timeoutMs: controlTimeoutMs }
    )) as AgentSessionAttachmentUploadCommitResult
  } catch (error) {
    pipeline?.cancel(error)
    await call('agentSessionAttachment.uploadAbort', { uploadId }, { abort: true }).catch(() => {})
    throw error
  } finally {
    options?.slotGate?.release()
  }
}
