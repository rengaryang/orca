import { agentChoiceCliApply } from '../../../agent-launch/choices/agent-choice-cli-apply'
import type { AgentSessionOptionCatalog, CatalogOption } from './agent-session-option-catalog-types'

const DOUBAO_EFFORT: CatalogOption = {
  id: 'effort',
  label: 'Reasoning effort',
  category: 'thought_level',
  kind: {
    type: 'select',
    choices: ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'].map((value) => ({
      value,
      label: value
    })),
    defaultValue: 'medium'
  },
  apply: agentChoiceCliApply(
    'doubao',
    [{ kind: 'value', names: ['--effort'], lift: 'separate-and-long-equals' }],
    '--effort'
  )
}

export const DOUBAO_LAUNCH_OPTION_CATALOG: AgentSessionOptionCatalog = {
  supportsWorkerLaunchPreferences: true,
  models: [],
  modelApply: agentChoiceCliApply(
    'doubao',
    [{ kind: 'value', names: ['--model'], lift: 'separate-and-long-equals' }],
    '--model'
  ),
  unknownModelOptions: [DOUBAO_EFFORT]
}

export const TRAEX_LAUNCH_OPTION_CATALOG: AgentSessionOptionCatalog = {
  supportsWorkerLaunchPreferences: true,
  models: [],
  modelApply: agentChoiceCliApply(
    'traex',
    [{ kind: 'value', names: ['-m', '--model'], lift: 'separate-and-long-equals' }],
    '--model'
  )
}

// DBCode advertises --model only for run, not its interactive entrypoint.
export const DBCODE_LAUNCH_OPTION_CATALOG: AgentSessionOptionCatalog = {
  models: [],
  modelApply: {},
  unknownModelOptions: [
    {
      id: 'nativeAutoApprove',
      label: 'Auto-approve unless denied',
      description: 'Use DBCode’s --auto; explicit permission denials still apply.',
      kind: { type: 'boolean', defaultValue: false },
      apply: {
        launchArgs: (value, trailing = []) =>
          (value === true || value === 'true') &&
          !trailing
            .slice(0, trailing.includes('--') ? trailing.indexOf('--') : trailing.length)
            .includes('--auto')
            ? ['--auto']
            : []
      }
    }
  ]
}
