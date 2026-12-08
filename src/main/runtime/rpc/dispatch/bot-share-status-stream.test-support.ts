import { z } from 'zod'
import type { RpcDispatcher } from '../dispatcher'
import type { BotShareCallerScope } from '../callers/rpc-caller-scope'
import { STRUCTURED_AGENT_SESSION_RUNTIME_CAPABILITY } from '../../../../shared/agent-session/capabilities/agent-session-runtime-capabilities'
const Session = z.object({ sessionId: z.string() })
const StatusEvent = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('snapshot'),
    sessions: z.array(Session),
    conversationNames: z.array(Session),
    namingActiveSessionIds: z.array(z.string())
  }),
  z.object({ type: z.literal('status'), session: Session })
])

export async function streamBotShareStatus(
  dispatcher: RpcDispatcher,
  scope: BotShareCallerScope
): Promise<string[]> {
  const streamed: string[] = []
  await dispatcher.dispatchStreamingObjects(
    { id: 'r1', authToken: '', method: 'agentSession.subscribeStatus', params: undefined },
    (response) => {
      if (response.ok && response.streaming) {
        const event = StatusEvent.parse(response.result)
        streamed.push(
          ...(event.type === 'snapshot'
            ? [
                ...event.sessions.map((session) => `snapshot:${session.sessionId}`),
                ...event.conversationNames.map((note) => `name:${note.sessionId}`),
                ...event.namingActiveSessionIds.map((sessionId) => `naming:${sessionId}`)
              ]
            : [`status:${event.session.sessionId}`])
        )
      }
    },
    {
      callerScope: scope,
      pairedDeviceId: 'share-device',
      clientKind: 'runtime',
      clientCapabilities: [STRUCTURED_AGENT_SESSION_RUNTIME_CAPABILITY],
      connectionId: 'share-connection'
    }
  )
  return streamed
}
