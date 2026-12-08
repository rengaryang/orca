import { agentShareCloudReason, reportAgentShareFailure } from '../../telemetry/agent-share-failure'
import {
  sharedBotHostKey,
  type SharedBotHeldMessage,
  type SharedBotHostEntry,
  type SharedBotHostStore
} from './shared-bot-host-store'
import { handOffSharedBotMessage, type HandOffResult } from './shared-bot-hand-off'
import type { SharedBotsCloud } from './shared-bots-cloud'
import type { SharedBotHeldAttachment } from './shared-bot-held-uploads'

export async function holdSharedBotSend(
  deps: {
    store: SharedBotHostStore
    cloud: () => SharedBotsCloud | null
    now: () => number
    changed: () => void
  },
  entry: SharedBotHostEntry,
  message: {
    chat: SharedBotHeldMessage['chat']
    clientMessageId: string
    text: string
    attachments: readonly SharedBotHeldAttachment[]
  },
  taken: (clientMessageId: string) => void,
  replaces?: string,
  startedAs?: string
): Promise<HandOffResult | null> {
  const hostKey = sharedBotHostKey(entry)
  const cloud = deps.cloud()
  if (!hostKey || !cloud) {
    return null
  }
  const result = await handOffSharedBotMessage(cloud, entry, hostKey, {
    ...message,
    sentAt: deps.now()
  })
  if (result.kind !== 'held') {
    reportAgentShareFailure({
      stage: 'held_send',
      reason: result.kind === 'too-large' ? 'too_large' : agentShareCloudReason(result.failure)
    })
  }
  if (result.kind === 'held') {
    taken(result.held.clientMessageId)
    await deps.store.updateDurably(entry.shareId, (current = entry) => ({
      ...current,
      held: [
        ...current.held.filter((held) => held.clientMessageId !== replaces),
        startedAs ? { ...result.held, startedAs } : result.held
      ]
    }))
    deps.changed()
  }
  return result
}

export function sharedBotHeldContent(
  blocks: readonly { type: string; text?: string; path?: string }[],
  read: (path: string) => SharedBotHeldAttachment | null
): { text: string; attachments: SharedBotHeldAttachment[]; paths: string[] } | null {
  const texts: string[] = []
  const attachments: SharedBotHeldAttachment[] = []
  const paths: string[] = []
  for (const block of blocks) {
    const attachment = block.type === 'image-ref' && block.path ? read(block.path) : null
    if (block.type === 'text' && block.text !== undefined) {
      texts.push(block.text)
    } else if (attachment && block.path) {
      attachments.push(attachment)
      paths.push(block.path)
    } else {
      return null
    }
  }
  return { text: texts.join('\n\n'), attachments, paths }
}
