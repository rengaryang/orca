import { createHash, randomUUID } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { sanitizeAgentSessionAttachmentName } from '../../../shared/agent-session/agent-session-attachments'
import { renameFileWithWindowsRetryAsync } from '../../../shared/file-write/windows-retry-file-operations'
import {
  createUploadFolder,
  removeOwnedUpload,
  writeContent
} from './agent-session-attachment-folder-ownership'
import {
  AGENT_SESSION_ATTACHMENT_PART_FILE,
  parseAgentSessionAttachmentStorePath
} from './agent-session-attachment-references'

export class AgentSessionAttachmentContentStore {
  private readonly contentWrites = new Map<string, Promise<void>>()
  private readonly pendingContent = new Set<string>()

  constructor(readonly rootDir: string) {}

  isWriting(uploadId: string): boolean {
    return this.contentWrites.has(uploadId)
  }
  /** Fresh files rely on the sweep's one-hour grace rather than in-flight tracking. */
  async storeFile(name: string, bytes: Buffer): Promise<string> {
    return this.storeWith(name, (partPath) => writeFile(partPath, bytes, { flag: 'wx' }))
  }

  /** One committed upload whose hidden part file `write` fills, renamed into place; returns its
   *  path. Not in flight meanwhile: the sweep leaves a folder this new alone for an hour. */
  async storeWith(name: string, write: (partPath: string) => Promise<void>): Promise<string> {
    const upload = { uploadDir: join(this.rootDir, randomUUID()), owned: false, part: false }
    const finalPath = join(upload.uploadDir, sanitizeAgentSessionAttachmentName(name))
    try {
      await createUploadFolder(this.rootDir, upload.uploadDir)
      upload.owned = true
      upload.part = true
      const partPath = join(upload.uploadDir, AGENT_SESSION_ATTACHMENT_PART_FILE)
      await write(partPath)
      // Rename is the commit: nothing fallible may follow it.
      await renameFileWithWindowsRetryAsync(partPath, finalPath)
    } catch (error) {
      await removeOwnedUpload(upload)
      throw error
    }
    return finalPath
  }

  /** Same bytes on the same UTC day, same path, so a re-sent image keeps one file. A reused folder is
   *  at most a day old, so the sweep cannot have marked it. The write finishes in the background;
   *  reads of the path wait for it through `whenWritten`. */
  storeContent(bytes: Buffer, extension: string): string {
    const day = Math.floor(Date.now() / (24 * 60 * 60 * 1000))
    const digest = createHash('sha256').update(bytes).update(`:${day}`).digest('hex')
    const uploadId = [
      digest.slice(0, 8),
      digest.slice(8, 12),
      digest.slice(12, 16),
      digest.slice(16, 20),
      digest.slice(20, 32)
    ].join('-')
    const uploadDir = join(this.rootDir, uploadId)
    const path = join(uploadDir, `image${extension}`)
    if (this.pendingContent.has(path)) {
      return path
    }
    // One write per folder at a time: concurrent ones would share its part file.
    const written = (this.contentWrites.get(uploadId) ?? Promise.resolve())
      .then(() => writeContent(uploadDir, path, bytes))
      // Once more, in case a sweep removed a crash-left part folder mid-write.
      .catch(() => writeContent(uploadDir, path, bytes))
      .catch(() => {})
    this.contentWrites.set(uploadId, written)
    this.pendingContent.add(path)
    void written.then(() => {
      this.pendingContent.delete(path)
      if (this.contentWrites.get(uploadId) === written) {
        this.contentWrites.delete(uploadId)
      }
    })
    return path
  }

  /** Settles once a pending `storeContent` write of this store path has finished or failed. */
  async whenWritten(filePath: string): Promise<void> {
    const uploadId = parseAgentSessionAttachmentStorePath(this.rootDir, filePath)?.uploadId
    await (uploadId ? this.contentWrites.get(uploadId) : undefined)
  }
}
