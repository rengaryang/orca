import { describe, expect, it } from 'vitest'
import type { TuiAgent } from '../../../agent-launch/catalog/tui-agent'
import type { SessionOptionValue } from '../../../native-chat/input/native-chat-session-options'
import { buildAgentStartupPlan } from '../../../agent-launch/startup/tui-agent-startup'
import { tokenizeStartupCommand } from '../../../agent-launch/startup/tui-agent-startup-shell'
import { resolveAgentLaunchCommand } from '../../../agent-launch/startup/tui-agent-launch-command'
import { resolveAgentSessionOptionLaunch } from './agent-session-option-launch'
import { agentPermissionChoices } from '../../../agent-launch/permissions/tui-agent-permission-choice'
import {
  resolveDetectedTuiAgentIds,
  KNOWN_TUI_AGENT_DETECTION_COMMANDS
} from '../../../agent-launch/catalog/tui-agent-detection-commands'
import { pickTuiAgent } from '../../../agent-launch/catalog/tui-agent-selection'
import { orderAgentLaunchPickerAgents } from '../../../agent-launch/picker/agent-launch-picker-rows'

describe('local CLI launch contracts', () => {
  it('discovers TraeX without adding a second Trae identity', () => {
    expect(
      resolveDetectedTuiAgentIds(
        KNOWN_TUI_AGENT_DETECTION_COMMANDS,
        new Set(['traex', 'traecli', 'doubao', 'dbcode']),
        'darwin'
      ).filter((agent) => ['trae', 'doubao', 'dbcode'].includes(agent))
    ).toEqual(['doubao', 'dbcode', 'trae'])
  })
  it.each(['doubao', 'dbcode'] as const)(
    'keeps %s available when it is the only installed CLI',
    (agent) => {
      expect(pickTuiAgent(null, [agent])).toBe(agent)
      expect(orderAgentLaunchPickerAgents(null, [agent])).toEqual([agent])
    }
  )

  it('keeps Doubao prompts out of its one-shot -p interface', () => {
    const plan = buildAgentStartupPlan({
      agent: 'doubao',
      prompt: '--help\n中文',
      platform: 'darwin',
      cmdOverrides: {},
      shell: 'posix'
    })
    expect(plan?.launchCommand).toBe('doubao')
    expect(plan?.launchCommand).not.toContain('-p')
  })

  it('passes DBCode a single interactive prompt operand', () => {
    const plan = buildAgentStartupPlan({
      agent: 'dbcode',
      prompt: '--help\n中文',
      platform: 'darwin',
      cmdOverrides: {},
      shell: 'posix'
    })
    expect(tokenizeStartupCommand(plan?.launchCommand ?? '', 'posix')).toMatchObject({
      ok: true,
      tokens: ['dbcode', '--prompt', '--help\n中文']
    })
  })
  it.each(['doubao', 'trae', 'dbcode'] as const)(
    'does not inject terminal choices into %s ACP overrides',
    (agent) => {
      expect(
        resolveAgentLaunchCommand({
          agent,
          cmdOverrides: { [agent]: `${agent === 'trae' ? 'traex' : agent} acp` },
          platform: 'darwin',
          shell: 'posix',
          sessionOptions: { model: 'account-model', permissionMode: 'full-access' }
        })
      ).toMatchObject({ ok: false })
    }
  )

  it.each<[TuiAgent, Record<string, SessionOptionValue>, string[]]>([
    [
      'doubao',
      { model: 'account-model', effort: 'high', permissionMode: 'ask' },
      ['--model', 'account-model', '--effort', 'high', '--permission-mode', 'ask_always']
    ],
    [
      'trae',
      { model: 'account-model', permissionMode: 'auto' },
      ['--model', 'account-model', '--permission-mode', 'auto']
    ],
    ['dbcode', { nativeAutoApprove: true }, ['--auto']]
  ])('serializes %s choices using its terminal grammar', (agent, choices, args) => {
    expect(resolveAgentSessionOptionLaunch(agent, choices).args).toEqual(args)
  })

  it('does not invent DBCode bypass or reasoning flags', () => {
    expect(agentPermissionChoices('dbcode')).not.toContain('full-access')
    expect(
      resolveAgentSessionOptionLaunch('dbcode', {
        model: 'provider/model',
        effort: 'high',
        permissionMode: 'full-access'
      }).args
    ).toEqual([])
  })

  it('does not append a second permission preset to native Trae permissions', () => {
    expect(
      resolveAgentSessionOptionLaunch(
        'trae',
        { model: 'account-model', permissionMode: 'full-access' },
        ['--permission-mode', 'default']
      ).args
    ).toEqual(['--model', 'account-model'])
  })
})
