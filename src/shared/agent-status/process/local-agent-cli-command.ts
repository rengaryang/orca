import {
  findInterpreterEntrypointToken,
  isInterpreterProcessName
} from './agent-command-line-entrypoint'

type Grammar = {
  commands: readonly string[]
  values: readonly string[]
  exits?: readonly string[]
  optionalValues?: readonly string[]
}

const TRAE_GRAMMAR: Grammar = {
  commands: [
    'worktree-apply',
    'backend',
    'image-transport',
    'dashboard',
    'exec',
    'e',
    'review',
    'login',
    'logout',
    'update',
    'release-notes',
    'mcp',
    'plugin',
    'connector',
    'channel',
    'acp',
    'app-server',
    'remote-control',
    'completion',
    'sandbox',
    'debug',
    'models',
    'apply',
    'a',
    'archive',
    'migrate-rollouts',
    'queue',
    'delete',
    'unarchive',
    'exec-server',
    'features',
    'doctor',
    'migrate',
    'help'
  ],
  values: [
    '-c',
    '--config',
    '-p',
    '--profile',
    '-m',
    '--model',
    '-C',
    '--cd',
    '-a',
    '--ask-for-approval',
    '-s',
    '--sandbox',
    '--permission-mode',
    '--enable',
    '--disable',
    '--remote',
    '--remote-auth-token-env',
    '--disabled-tool',
    '--session-id',
    '--shell-tool-timeout',
    '--local-provider',
    '--worktree-base',
    '--worktree-mode',
    '--add-dir',
    '--allowed-tool',
    '--disallowed-tool',
    '-i',
    '--image'
  ],
  optionalValues: ['--resume', '-w', '--worktree'],
  exits: ['--acp']
}
const DOUBAO_GRAMMAR: Grammar = {
  commands: ['acp', 'model', 'auth', 'login', 'logout', 'delete', 'rename', 'exit'],
  values: ['-C', '--model', '--effort', '--permission-mode'],
  optionalValues: ['--resume'],
  exits: [
    '-p',
    '--acp',
    '--list',
    '--export',
    '--service-start',
    '--service-stop',
    '--service-status',
    '--service-restart'
  ]
}
const DBCODE_GRAMMAR: Grammar = {
  commands: [
    'login',
    'upgrade',
    'update',
    'uninstall',
    'acp',
    'api',
    'debug',
    'auth',
    'mcp',
    'plugin',
    'models',
    'stats',
    'run',
    'session',
    'service',
    'reload',
    'pair',
    'serve'
  ],
  values: ['--server', '-s', '--session', '--prompt', '--log-level', '--completions'],
  exits: ['--completions']
}

function nonInteractive(tokens: readonly string[], grammar: Grammar): boolean {
  const command =
    (tokens[0] ?? '')
      .split(/[\\/]/)
      .pop()
      ?.replace(/\.(?:exe|cmd|bat|ps1)$/i, '')
      .toLowerCase() ?? ''
  const entrypoint = isInterpreterProcessName(command)
    ? findInterpreterEntrypointToken([...tokens], command)
    : null
  const start = entrypoint ? tokens.indexOf(entrypoint, 1) + 1 : 1
  let operandSeen = false
  for (let index = start; index < tokens.length; index += 1) {
    const token = tokens[index]
    if (token === '--') {
      return false
    }
    const name = token.split('=', 1)[0]
    if (['-h', '--help', '-v', '-V', '--version'].includes(name) || grammar.exits?.includes(name)) {
      return true
    }
    if (grammar.values.includes(name)) {
      if (token === name) {
        index += 1
      }
      continue
    }
    if (grammar.optionalValues?.includes(name)) {
      if (token === name && tokens[index + 1] && !tokens[index + 1].startsWith('-')) {
        index += 1
      }
      continue
    }
    if (token.startsWith('-') || operandSeen) {
      continue
    }
    if (grammar.commands.includes(token)) {
      return true
    }
    operandSeen = true
  }
  return false
}

export const isTraeNonInteractiveCommand = (tokens: readonly string[]): boolean =>
  nonInteractive(tokens, TRAE_GRAMMAR)
export const isDoubaoNonInteractiveCommand = (tokens: readonly string[]): boolean =>
  nonInteractive(tokens, DOUBAO_GRAMMAR)
export const isDbcodeNonInteractiveCommand = (tokens: readonly string[]): boolean =>
  nonInteractive(tokens, DBCODE_GRAMMAR)

export function isLocalAgentCliNonInteractiveCommand(
  agent: string,
  tokens: readonly string[]
): boolean {
  return agent === 'trae'
    ? isTraeNonInteractiveCommand(tokens)
    : agent === 'doubao'
      ? isDoubaoNonInteractiveCommand(tokens)
      : agent === 'dbcode'
        ? isDbcodeNonInteractiveCommand(tokens)
        : false
}
