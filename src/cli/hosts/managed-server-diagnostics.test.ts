import { afterEach, expect, it, vi } from 'vitest'
import { RuntimeClient } from '../runtime/client'
import { RuntimeClientError } from '../runtime/connection/types'
import { MANAGED_SERVER_HANDLERS } from './managed-server'
import { MANAGED_SERVER_RUNTIME_CAPABILITY } from '../../shared/remote-runtime/protocol/host-runtime-capabilities'

afterEach(() => vi.restoreAllMocks())
it('prints diagnostic evidence in text and fails explicitly on an older host', async () => {
  const client = new RuntimeClient('/tmp/unused-managed-diagnostic-profile')
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  const call = vi
    .spyOn(client, 'call')
    .mockResolvedValueOnce({
      id: 'status',
      ok: true,
      result: { capabilities: [MANAGED_SERVER_RUNTIME_CAPABILITY] },
      _meta: { runtimeId: 'local' }
    })
    .mockResolvedValueOnce({
      id: 'diagnostic',
      ok: true,
      result: {
        observationOnly: true,
        exitConfirmed: false,
        stopAdmission: 'pid-readiness-mismatch'
      },
      _meta: { runtimeId: 'local' }
    })
  const context = {
    client,
    cwd: '.',
    flags: new Map<string, string | boolean>([
      ['environment', 'server'],
      ['stop-diagnostics', true]
    ]),
    json: false
  }
  await MANAGED_SERVER_HANDLERS['environment status']!(context)
  expect(log.mock.calls.flat().join('\n')).toContain('pid-readiness-mismatch')
  call
    .mockResolvedValueOnce({
      id: 'status',
      ok: true,
      result: { capabilities: [MANAGED_SERVER_RUNTIME_CAPABILITY] },
      _meta: { runtimeId: 'local' }
    })
    .mockRejectedValueOnce(new RuntimeClientError('method_not_found', 'Unknown method'))
  await expect(MANAGED_SERVER_HANDLERS['environment status']!(context)).rejects.toMatchObject({
    code: 'incompatible_runtime'
  })
})
