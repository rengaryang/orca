import { writeSerializedSecureFile } from '../../../shared/secure-storage/secure-file-serialized-write'
import type { SharedBotHostEntry } from './shared-bot-host-store'

export async function writeSharedBotHostDurably(
  path: string,
  state: {
    unread: () => boolean
    entries: () => readonly SharedBotHostEntry[]
    contents: (entries: readonly SharedBotHostEntry[]) => string
    publish: (entries: SharedBotHostEntry[], entry: SharedBotHostEntry) => void
  },
  shareId: string,
  update: (entry: SharedBotHostEntry | undefined) => SharedBotHostEntry
): Promise<void> {
  while (true) {
    if (state.unread()) {
      throw new Error('Cannot durably save an unreadable shared agent')
    }
    const before = state.entries()
    const entry = update(before.find((other) => other.shareId === shareId))
    const entries = [...before.filter((other) => other.shareId !== shareId), entry]
    const published = await writeSerializedSecureFile(path, state.contents(entries), {
      durable: true,
      shouldPublish: () => state.entries() === before && !state.unread()
    })
    if (published && state.entries() === before && !state.unread()) {
      state.publish(entries, entry)
      return
    }
  }
}

export function sharedBotHostsContents(
  entries: readonly SharedBotHostEntry[],
  kept: { shares: unknown[]; declined: unknown[]; top: Record<string, unknown> },
  declined: Iterable<unknown>
): string {
  return JSON.stringify(
    {
      ...kept.top,
      v: 1,
      shares: [...entries, ...kept.shares],
      declined: [...declined, ...kept.declined]
    },
    null,
    2
  )
}

export async function writeSharedBotHostsBestEffort(path: string, contents: string): Promise<void> {
  try {
    await writeSerializedSecureFile(path, contents)
  } catch (error) {
    console.warn('[shared-agents] could not save shared agents', error)
  }
}
