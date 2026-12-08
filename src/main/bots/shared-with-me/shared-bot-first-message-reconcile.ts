import type { SharedBotHostEntry, SharedBotHostStore } from './shared-bot-host-store'
import type { SharedBotsCloud } from './shared-bots-cloud'

export async function reconcileSharedBotFirstMessages(
  deps: { store: SharedBotHostStore; cloud: () => SharedBotsCloud | null },
  entry: SharedBotHostEntry
): Promise<void> {
  if (!entry.firstMessageStarts?.some((row) => row.outcome === 'unknown')) {
    return
  }
  try {
    const answer = await deps.cloud()?.mine()
    if (!answer?.ok) {
      return
    }
    const share = answer.value.shares.find((row) => row.shareId === entry.shareId)
    if (!share) {
      return
    }
    await deps.store.updateDurably(entry.shareId, (current) => {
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
