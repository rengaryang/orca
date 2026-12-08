import { afterEach, describe, expect, it } from 'vitest'
import type { RpcContext } from '../../core'
import type { RpcCallerScope } from '../../callers/rpc-caller-scope'
import {
  registerManagedServerActions,
  type ManagedServerActions
} from '../../../hosts/management/managed-server-actions-registry'
import { MANAGED_SERVER_METHODS } from './managed-server'
import { RpcDispatcher } from '../../dispatcher'
import type { OrcaRuntimeService } from '../../../orca-runtime'

const update = MANAGED_SERVER_METHODS.find((method) => method.name === 'managedServer.update')!

function updateAs(callerScope: RpcCallerScope | undefined, params: Record<string, unknown>) {
  const calls: unknown[][] = []
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the update handler calls only update.
  registerManagedServerActions({
    update: async (...args: unknown[]) => {
      calls.push(args)
      return { outcome: 'updated' }
    }
  } as unknown as ManagedServerActions)
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the handler reads only callerScope.
  const context = { callerScope } as RpcContext
  const parsed = update.params.parse({ selector: 'server-1', ...params })
  // The dispatcher awaits the handler, so a throw reaches the phone as a rejection.
  return { result: async () => update.handler(parsed, context), calls }
}

afterEach(() => registerManagedServerActions(null))

describe('managedServer.update caller scope', () => {
  it('keeps a phone to Update anyway: forcing or ending in-process terminals is refused', async () => {
    for (const params of [{ endInProcessTerminals: true }, { force: true }]) {
      const phone = updateAs({ kind: 'mobile' }, params)
      await expect(phone.result()).rejects.toThrow('managed_server_update_option_not_allowed')
      expect(phone.calls).toEqual([])
    }
    const anyway = updateAs(
      { kind: 'mobile' },
      { pastLiveTerminals: { incumbentVersion: '0.1.0+a', uncounted: true } }
    )
    await anyway.result()
    expect(anyway.calls).toEqual([
      ['server-1', false, { incumbentVersion: '0.1.0+a', uncounted: true }, false]
    ])
  })

  it('leaves the desktop and CLI their force and end-terminals options', async () => {
    for (const scope of [undefined, { kind: 'runtime-paired', grants: [] } as const]) {
      const desktop = updateAs(scope, { force: true, endInProcessTerminals: true })
      await desktop.result()
      expect(desktop.calls).toEqual([['server-1', true, undefined, true]])
    }
  })
})

it('refuses managed stop evidence to mobile callers before registry access', () => {
  const diagnostic = MANAGED_SERVER_METHODS.find(
    (method) => method.name === 'managedServer.stopDiagnostics'
  )!
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the rejection only reads callerScope and never touches runtime.
  const context = { callerScope: { kind: 'mobile' } } as RpcContext
  expect(() =>
    diagnostic.handler(diagnostic.params.parse({ selector: 'server' }), context)
  ).toThrow('not available to mobile')
})

it('dispatches diagnostic authority independently and rejects older hosts', async () => {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: dispatcher admission and denied calls need only the runtimeId; allowed calls use the registered action.
  const runtime = { getRuntimeId: () => 'diagnostic-test' } as OrcaRuntimeService
  const result = { observationOnly: true, exitConfirmed: false }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only stopDiagnostics is invoked by this narrowly scoped dispatcher.
  registerManagedServerActions({
    stopDiagnostics: async () => result
  } as unknown as ManagedServerActions)
  for (const callerScope of [
    { kind: 'owner' } as const,
    { kind: 'runtime-paired', grants: [] } as const,
    { kind: 'mobile' } as const,
    { kind: 'bot-share', botId: 'bot', accountId: 'teammate' } as const
  ]) {
    const dispatcher = new RpcDispatcher({ runtime, methods: MANAGED_SERVER_METHODS, callerScope })
    const response = await dispatcher.dispatch({
      id: 'diagnostic',
      method: 'managedServer.stopDiagnostics',
      params: { selector: 'server' },
      authToken: 'test'
    })
    expect(response.ok).toBe(callerScope.kind === 'owner' || callerScope.kind === 'runtime-paired')
  }
  const old = new RpcDispatcher({ runtime, methods: [] })
  const reply = await old.dispatch({
    id: 'old',
    method: 'managedServer.stopDiagnostics',
    params: { selector: 'server' },
    authToken: 'test'
  })
  expect(reply).toMatchObject({ ok: false, error: { code: 'method_not_found' } })
})
