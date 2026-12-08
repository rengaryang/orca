import { describe, expect, it } from 'vitest'
import { recognizeAgentProcessFromCommandLine } from './agent-process-recognition'

describe('local agent CLI command grammar', () => {
  it.each([
    ['traex', 'traex'],
    ['traecli -p review', 'trae'],
    ['traex --profile exec', 'traex'],
    ['traex -c model="exec" -- "models"', 'traex'],
    ['traex --resume saved-id', 'traex'],
    ['traex resume saved-id', 'traex'],
    ['traex -m models "review this"', 'traex'],
    ['traex -- --help', 'traex'],
    ['doubao', 'doubao'],
    ['doubao -C /tmp/project --resume saved-id', 'doubao'],
    ['node /usr/local/lib/node_modules/@bytedance-dev/doubao-cli/scripts/run.cjs', 'doubao'],
    ['dbcode --standalone --prompt "中文\n--help"', 'dbcode'],
    ['dbcode --session saved-id', 'dbcode'],
    ['traex exec', null],
    ['traex exec resume saved-id', null],
    ['traex -p review exec resume saved-id', null],
    ['traecli acp serve', null],
    ['traex --acp', null],
    ['traex app-server --stdio', null],
    ['traex models --json', null],
    ['traex login status', null],
    ['traex --version', null],
    ['traex -c model="review" models', null],
    ['doubao -p "--help"', null],
    ['doubao acp serve', null],
    ['doubao model list --json', null],
    ['doubao auth status', null],
    ['doubao --list', null],
    ['node /usr/local/lib/node_modules/@bytedance-dev/doubao-cli/scripts/run.cjs -p task', null],
    ['dbcode run --format json', null],
    ['dbcode acp', null],
    ['dbcode models', null],
    ['dbcode auth list', null],
    ['dbcode session list', null],
    ['dbcode serve', null],
    ['dbcode --version', null]
  ])('%s identifies an interactive agent as %s', (command, agent) => {
    expect(recognizeAgentProcessFromCommandLine(command)?.agent ?? null).toBe(agent)
  })
})
