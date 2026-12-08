import { nextPairingStep, type MineShare } from './shared-bot-pairing'
import type { SharedBotHostEntry, SharedBotHostStore } from './shared-bot-host-store'
import type { SharedBotHostLink } from './shared-bot-host-link'
import type { SharedBotsCloud } from './shared-bots-cloud'
import type { SharedBotHostFailures } from './shared-bot-host-failures'

export async function advanceSharedBotHost(
  entry: SharedBotHostEntry,
  share: MineShare | undefined,
  deps: {
    store: SharedBotHostStore
    cloud: () => SharedBotsCloud | null
    now: () => number
    link: (entry: SharedBotHostEntry) => SharedBotHostLink
    accepted: (entry: SharedBotHostEntry) => void
    endRemoved: (shareId: string) => Promise<void>
    failures?: SharedBotHostFailures
  }
): Promise<void> {
  if (!share) {
    return
  }
  const step = nextPairingStep(entry, share, deps.now())
  if (step.kind === 'accept') {
    const answer = await deps
      .cloud()
      ?.accept(entry.shareId, {
        v: 1,
        devicePublicKey: entry.deviceKey.publicKeyB64,
        sealKey: entry.sealKey.publicKeyB64
      })
    if (answer?.ok) {
      deps.store.put({ ...(deps.store.get(entry.shareId) ?? entry), acceptedAt: deps.now() })
      deps.accepted(entry)
    }
  } else if (step.kind === 'connect' && (step.credential.kind === 'invite' || share.hostOnline)) {
    const link = await deps.link(entry).connect()
    deps.failures?.linked(entry.shareId, link, share.hostOnline)
    await deps.endRemoved(entry.shareId)
  }
}
