// @vitest-environment happy-dom
import { readFile } from 'node:fs/promises'
import { act, cleanup, renderHook } from '@testing-library/react'
import { useEffect, useRef } from 'react'
import { c } from 'react/compiler-runtime'
import { transform } from 'oxc-transform-react'
import { afterEach, expect, test } from 'vitest'
import * as subscriptions from '../../../../mobile/src/terminal/session/streaming/mobile-terminal-stream-subscribe'

afterEach(cleanup)

test('compiled terminal reconciliation preserves hook slots and connection history across renders', async () => {
  const filename =
    'mobile/src/terminal/session/streaming/use-reconcile-visible-terminal-subscriptions.ts'
  const result = await transform(filename, await readFile(filename, 'utf8'), {
    lang: 'ts',
    sourceType: 'module',
    jsx: 'preserve',
    reactCompiler: { target: '19' }
  })
  const compiled = new Function(
    '_c',
    'useEffect',
    'useRef',
    'sub',
    `${result.code.replace(/^import .*;\n/gm, '').replace('export function', 'function')}
return useReconcileVisibleTerminalSubscriptions;`
  )(c, useEffect, useRef, subscriptions)
  const released = []
  const visible = ['terminal-one']
  const model = {
    connState: 'connected',
    terminalResume: { canResume: () => true },
    unsubscribeTerminal: (handle) => released.push(handle),
    subscribeToTerminal: () => {},
    visibleTerminalHandles: visible,
    visibleTerminalHandlesRef: { current: visible },
    routeShownRef: { current: true },
    terminalUnsubsRef: { current: new Map([['terminal-one', () => {}]]) },
    explicitOpenHandlesRef: { current: new Set() }
  }
  const hook = renderHook(({ state }) => compiled({ ...model, connState: state }), {
    initialProps: { state: 'connected' }
  })
  act(() => hook.rerender({ state: 'disconnected' }))
  expect(released).toEqual(['terminal-one'])
  act(() => hook.rerender({ state: 'disconnected' }))
  expect(released).toEqual(['terminal-one'])
})
