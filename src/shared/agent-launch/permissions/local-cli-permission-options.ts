export const TRAE_PERMISSION_CARRIERS = [
  '--permission-mode',
  '-a',
  '--ask-for-approval',
  '-s',
  '--sandbox',
  '-y',
  '--dangerously-bypass-approvals-and-sandbox'
] as const

export const TRAE_PERMISSION_VALUES = [
  '-p',
  '--profile',
  '-c',
  '--config',
  '-C',
  '--cd',
  '-a',
  '--ask-for-approval',
  '-s',
  '--sandbox',
  '--permission-mode'
] as const
