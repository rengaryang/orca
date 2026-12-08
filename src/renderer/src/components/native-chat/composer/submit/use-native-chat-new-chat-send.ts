import { useSyncExternalStore } from 'react'
import { createNonSecureContextUuid } from '../../../../../../shared/identifiers/non-secure-context-uuid'
import { createStructuredAgentSessionOperationId } from '../../../../../../shared/agent-session/lifecycle/operations/structured-agent-session-mutation'
import { structuredAgentSessionSendBody } from '../../../../../../shared/agent-session/requests/structured-agent-session-send-mutation'
import { BOTS_SESSION_START_MESSAGE_RUNTIME_CAPABILITY } from '../../../../../../shared/bots/bot-session-start-message'
import type { Bot } from '../../../../../../shared/bot-types'
import {
  resolveWorkspaceAction,
  startWorkspaceAgentSessionWithMessage
} from '../../../bots/workspace-agent-target'
import { openBotChatTab } from '../../../bots/bot-session-open'
import { activateAiVaultStructuredSession } from '@/lib/agent-session/open/activate-ai-vault-structured-session'
import { useStructuredAgentSessionHostCapabilityState } from '@/runtime/native-chat/host-capabilities/structured-agent-session-host-capability'
import { createBotNewChatSubmission } from './native-chat-bot-new-chat-submission'
import { nativeChatStructuredPrompt } from './native-chat-structured-composer-dispatch'
import type { NativeChatStructuredComposerTransport } from './native-chat-structured-composer-transport'
import { structuredAgentSessionPayloadFingerprint } from '../../../../../../shared/agent-session/lifecycle/operations/structured-agent-session-mutation'
import { structuredAgentSessionDraftScopeKey } from '../../drafts/native-chat-draft-scope'
import {
  readNativeChatComposerDraft,
  subscribeToNativeChatComposerDraft
} from '../../drafts/native-chat-composer-draft-store'
import {
  holdNativeChatNewChatDraft,
  settleNativeChatNewChatDraft
} from '../../drafts/native-chat-new-chat-held-draft'
import { nativeChatComposerDraftWriteSettled } from '../../drafts/native-chat-composer-draft-persistence'
import type { NativeChatPendingNewChatSend } from '../../drafts/native-chat-pending-new-chat-send'
import { recoverNativeChatNewChatSubmission } from './native-chat-new-chat-recovery'
function secureSubmissionUuid(): string {
  if (typeof globalThis.crypto?.getRandomValues !== 'function') {
    throw new Error('Secure identifiers are unavailable. Your draft was not sent.')
  }
  return createNonSecureContextUuid()
}

const pending = new Map<string, ReturnType<typeof createBotNewChatSubmission>>()
const listeners = new Map<string, Set<() => void>>()
const revisions = new Map<string, number>()
const identities = new Map<
  string,
  {
    fingerprint: string
    identity: { sessionId: string; clientOperationId: string; clientMessageId: string }
  }
>()
const notify = (key: string) => {
  revisions.set(key, (revisions.get(key) ?? 0) + 1)
  listeners.get(key)?.forEach((listener) => listener())
}

export function useNativeChatNewChatSend(args: {
  bot: Bot | null
  workspaceId?: string
  sourceSessionId: string
  working: boolean
  onError: NativeChatStructuredComposerTransport['onError']
}): NativeChatStructuredComposerTransport['newChat'] {
  const { bot, workspaceId, sourceSessionId, onError } = args
  const resolved = bot ? resolveWorkspaceAction(bot, workspaceId) : null
  const capability = useStructuredAgentSessionHostCapabilityState(
    resolved?.target ?? null,
    BOTS_SESSION_START_MESSAGE_RUNTIME_CAPABILITY
  )
  const key = JSON.stringify([workspaceId, sourceSessionId])
  useSyncExternalStore(
    (listener) => {
      const scoped = listeners.get(key) ?? new Set<() => void>()
      scoped.add(listener)
      listeners.set(key, scoped)
      return () => {
        scoped.delete(listener)
        if (!scoped.size) {
          listeners.delete(key)
        }
      }
    },
    () => revisions.get(key) ?? 0
  )
  const operation = pending.get(key)
  const draftScope = structuredAgentSessionDraftScopeKey(sourceSessionId)
  const storedDraft = useSyncExternalStore(
    (listener) => subscribeToNativeChatComposerDraft(draftScope, listener),
    () => readNativeChatComposerDraft(draftScope)
  )
  const recovered = storedDraft.pendingNewChatSend
  if (!bot || (!args.working && !operation && !recovered)) {
    return undefined
  }
  const report = async (run: Promise<{ messageOutcome: string; reason?: string }>) => {
    const outcome = await run
    if (outcome.messageOutcome === 'refused') {
      pending.delete(key)
      notify(key)
      onError(outcome.reason ?? 'New chat was not sent. Your draft is unchanged.')
    } else if (outcome.messageOutcome === 'unknown') {
      onError(
        outcome.reason ??
          'New chat admission is unknown. Keep this draft and check the same submission.'
      )
    }
    return outcome.messageOutcome === 'accepted'
  }
  const recover = async (replay: boolean) => {
    if (!recovered || !resolved) {
      return
    }
    const outcome = await recoverNativeChatNewChatSubmission(
      draftScope,
      recovered,
      resolved,
      replay
    )
    await report(Promise.resolve(outcome))
    if (operation) {
      operation.reconcile(outcome)
    }
    if (outcome.messageOutcome === 'accepted') {
      void openBotChatTab(resolved.agent, recovered.sessionId)
    }
  }
  return {
    capability,
    pending: operation !== undefined || recovered !== undefined,
    unknown: operation?.state === 'unknown' || (!operation && recovered !== undefined),
    reason: operation?.reason,
    retry: () => {
      void recover(false)
    },
    replay: () => {
      if (operation?.state === 'unknown') {
        void report(operation.retry())
      } else {
        void recover(true)
      }
    },
    send: async (text, attachments, request, custody) => {
      if (!resolved?.target || capability !== 'supported' || pending.has(key)) {
        custody.release()
        return false
      }
      const fingerprint = JSON.stringify([text, attachments, request.skills])
      const earlier = identities.get(key)
      const identity =
        earlier?.fingerprint === fingerprint
          ? earlier.identity
          : {
              sessionId: createNonSecureContextUuid(),
              clientOperationId: createStructuredAgentSessionOperationId(secureSubmissionUuid),
              clientMessageId: secureSubmissionUuid()
            }
      identities.set(key, { fingerprint, identity })
      let body: ReturnType<typeof structuredAgentSessionSendBody> | undefined
      let preparedDraft = custody.submittedDraft
      let held: NativeChatPendingNewChatSend | undefined
      const submission = createBotNewChatSubmission({
        ...identity,
        changed: () => notify(key),
        consume: () => {
          custody.consume()
          if (held) {
            settleNativeChatNewChatDraft(draftScope, held, 'accepted')
          }
          identities.delete(key)
          pending.delete(key)
          notify(key)
          const open = resolved.isOwnWorkspace
            ? openBotChatTab(resolved.agent, identity.sessionId)
            : activateAiVaultStructuredSession(
                {
                  structuredSession: {
                    workspaceId: resolved.workspaceId,
                    sessionId: identity.sessionId
                  }
                },
                undefined,
                resolved.activationTarget
              )
          void open.catch(() =>
            onError('Message accepted. Open the new chat from Chats; do not send it again.')
          )
        },
        release: () => {
          if (held && submission.state === 'refused') {
            settleNativeChatNewChatDraft(draftScope, held, 'refused')
          }
          custody.release()
        },
        submit: async (ids) => {
          if (!body) {
            try {
              const input = {
                text: nativeChatStructuredPrompt(text, attachments),
                attachments: attachments.map(({ path, connectionId }) => ({
                  path,
                  previewUri: path,
                  ...(connectionId ? { connectionId } : {})
                }))
              }
              const prepared = custody.prepare
                ? await custody.prepare(input, {
                    sessionId: ids.sessionId,
                    botMessageOwner: {
                      botId: resolved.agent.id,
                      clientMessageId: ids.clientMessageId,
                      messageStart: {
                        sessionId: ids.sessionId,
                        clientOperationId: ids.clientOperationId
                      }
                    },
                    runtimeEnvironmentId:
                      resolved.target?.kind === 'environment'
                        ? resolved.target.environmentId
                        : null,
                    worktreeId: resolved.workspaceId
                  })
                : input
              body = structuredAgentSessionSendBody(
                prepared.text,
                prepared.attachments ?? [],
                request.skills
              )
              preparedDraft = {
                ...custody.submittedDraft,
                text: prepared.text,
                images: (prepared.attachments ?? []).map((image, index) => ({
                  id: attachments[index]?.id ?? String(index),
                  path: image.path,
                  ...(image.connectionId ? { connectionId: image.connectionId } : {})
                }))
              }
            } catch (error) {
              return {
                sessionId: ids.sessionId,
                messageOutcome: 'refused',
                reason:
                  error instanceof Error ? error.message : 'Attachments could not be prepared.'
              }
            }
            held = {
              ...identity,
              botId: resolved.agent.id,
              workspaceId: resolved.workspaceId,
              target: resolved.target!,
              fingerprint: structuredAgentSessionPayloadFingerprint({
                method: 'bots.session.start',
                sessionId: ids.sessionId,
                fields: {
                  botId: resolved.agent.id,
                  message: { clientMessageId: ids.clientMessageId, body }
                }
              }),
              heldDraftScope: `bot-new-chat-held:${ids.clientMessageId}`,
              state: 'pending'
            }
            holdNativeChatNewChatDraft(draftScope, held, preparedDraft, custody.submittedDraft)
            if (
              !(await nativeChatComposerDraftWriteSettled(held.heldDraftScope)) ||
              !(await nativeChatComposerDraftWriteSettled(draftScope))
            ) {
              return {
                sessionId: ids.sessionId,
                messageOutcome: 'refused',
                reason: 'Draft custody could not be saved. Your message was not sent.'
              }
            }
          }
          return startWorkspaceAgentSessionWithMessage(resolved, {
            message: { clientMessageId: ids.clientMessageId, body },
            messageStart: { sessionId: ids.sessionId, clientOperationId: ids.clientOperationId }
          })
        }
      })
      pending.set(key, submission)
      notify(key)
      const accepted = await report(submission.run())
      if (held && submission.state === 'unknown') {
        settleNativeChatNewChatDraft(draftScope, held, 'unknown')
      }
      return accepted
    }
  }
}
