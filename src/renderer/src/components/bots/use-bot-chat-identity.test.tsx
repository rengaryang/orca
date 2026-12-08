// @vitest-environment happy-dom
import { renderHook } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { makeTestBot } from '../../../../shared/bots/bot.test-fixture'
import { useBotChatIdentity } from './use-bot-chat-identity'

const fixture = vi.hoisted((): { chats: { chatId: string }[]; host: string; folder: string } => ({
  chats: [],
  host: 'local',
  folder: 'folder-one'
}))
vi.mock('@/lib/bot-hosts', () => ({ isListedBotHost: () => true }))
vi.mock('@/runtime/rpc/targets/runtime-client-target', () => ({
  getRuntimeTargetHostId: () => fixture.host
}))
vi.mock('@/lib/bot-catalog', () => ({ useBotsEnabled: () => true, useBots: () => [bot] }))
vi.mock('@/store', () => ({
  useAppStore: (select: (state: { folderWorkspaces: never[] }) => unknown) =>
    select({ folderWorkspaces: [] })
}))
vi.mock('../../store/folder-workspaces/folder-workspace-record-index', () => ({
  selectFolderWorkspaceOnHost: () => ({ id: fixture.folder })
}))
vi.mock('./use-bot-chat-tree', () => ({
  useBotChatTree: () => ({ state: 'ready', chats: fixture.chats })
}))
vi.mock('./bot-avatar-image', () => ({ useBotAvatarLook: () => ({ src: null, outfit: null }) }))
vi.mock('../native-chat/pane/ownership/use-native-chat-tab-owner', () => ({
  useNativeChatTabOwnerWorktreeId: () => null
}))
const bot = makeTestBot({ id: 'owner-bot', hostId: 'local', folderWorkspaceId: 'folder-one' })

it('recognizes an accepted sidechat only from its same-host same-folder authoritative tree', () => {
  fixture.chats = [{ chatId: 'accepted-sidechat' }]
  fixture.host = 'local'
  fixture.folder = 'folder-one'
  const read = (session: string) =>
    renderHook(() => useBotChatIdentity('folder:folder-one', session, { kind: 'local' })).result
      .current
  expect(read('accepted-sidechat')).toBe(bot)
  expect(read('ordinary-chat')).toBeNull()
  fixture.host = 'other-host'
  expect(read('accepted-sidechat')).toBeNull()
  fixture.host = 'local'
  fixture.folder = 'other-folder'
  expect(read('accepted-sidechat')).toBeNull()
})
