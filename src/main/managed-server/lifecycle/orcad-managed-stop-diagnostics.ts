import type { OrcadManagedStopDiagnostics } from '../../../shared/remote-runtime/orcad-lifecycle/orcad-managed-runtime'
import { quotePosixShell } from '../../../shared/shell/launch/shell-argument-quoting'
import { isWindowsRemoteHost, joinRemotePath } from '../../ssh/remote-host/ssh-remote-platform'
import { execOrcadRemote } from '../install/orcad-remote-runtime-control'
import type { OrcadSlotOptions } from '../activation/orcad-recovery-slot'
import { orcadActivationFenceLockDir } from '../activation/orcad-activation-transaction'
import { ORCAD_LOCK_FILE_NAME } from '../../orcad/instance-lock/orcad-instance-lock'
import { PRIMARY_RUNTIME_METADATA_FILE } from '../../../shared/remote-runtime/bootstrap/runtime-bootstrap'
import { ORCAD_READINESS_MAX_BYTES } from '../install/orcad-remote-host-support'

const UNKNOWN: OrcadManagedStopDiagnostics = {
  observationOnly: true,
  unavailableReason: 'system-python-unavailable',
  recordedPid: null,
  readinessPid: null,
  readiness: 'unreadable',
  runtimeSelection: 'unverifiable',
  stopRequest: 'unverifiable',
  liveness: 'UNKNOWN',
  dataRootOwner: 'unverifiable',
  ownerPid: null,
  activationFence: 'unverifiable',
  exitConfirmed: false,
  stopAdmission: 'runtime-unverifiable'
}

// Isolated OS interpreter only: never load the investigated slot's runtime or code.
const SCRIPT = String.raw`
import os,sys,stat,json
paths=json.loads(sys.argv[1])
interpreter=os.lstat('/usr/bin/python3')
if not stat.S_ISREG(interpreter.st_mode) or interpreter.st_uid!=0 or interpreter.st_mode&0o022: raise RuntimeError('unsafe system interpreter')
def identity(s):
 return (s.st_dev,s.st_ino,s.st_mode,s.st_size,s.st_mtime_ns,s.st_ctime_ns)
def read(path,limit):
 fd=None
 try:
  before=os.lstat(path)
  if not stat.S_ISREG(before.st_mode) or before.st_size>limit: return ('unknown',None,None)
  fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
  opened=os.fstat(fd)
  if identity(before)!=identity(opened): return ('unknown',None,None)
  data=os.read(fd,limit+1)
  after=os.fstat(fd)
  if len(data)!=opened.st_size or len(data)>limit or identity(opened)!=identity(after) or identity(after)!=identity(os.lstat(path)): return ('unknown',None,None)
  return ('read',data.decode('utf8'),identity(after))
 except FileNotFoundError: return ('absent',None,None)
 except (OSError,ValueError,UnicodeError): return ('unknown',None,None)
 finally:
  if fd is not None: os.close(fd)
def directory(path):
 try:
  s=os.lstat(path)
  return identity(s) if stat.S_ISDIR(s.st_mode) else None
 except OSError: return None
def pid(value):
 try:
  n=int(value)
  return n if str(n)==str(value).strip() and n>1 and n<=9007199254740991 else None
 except (ValueError,TypeError): return None
def alive(n):
 if n is None: return 'UNKNOWN'
 try: os.kill(n,0); return 'LIVE'
 except ProcessLookupError: return 'DEAD'
 except OSError: return 'UNKNOWN'
def snapshot():
 return [read(p,(64,${ORCAD_READINESS_MAX_BYTES},0,65536,65536,0)[i]) if i not in (2,5) else (('absent',None,None) if not os.path.lexists(p) else ('read',None,None) if os.path.isfile(p) and not os.path.islink(p) else ('unknown',None,None)) for i,p in enumerate(paths[2:])]
root=directory(paths[0]);profile=directory(paths[1])
result={'observationOnly':True,'unavailableReason':None,'recordedPid':None,'readinessPid':None,'readiness':'unreadable','runtimeSelection':'selected','stopRequest':'unverifiable','liveness':'UNKNOWN','dataRootOwner':'unverifiable','ownerPid':None,'activationFence':'unverifiable','exitConfirmed':False,'stopAdmission':'readiness-unverifiable'}
if root is not None and profile is not None:
 first=snapshot()
 p=pid(first[0][1]); result['recordedPid']=p
 live=alive(p)
 try:
  r=json.loads(first[1][1]); rp=pid(r.get('health',{}).get('pid'))
  if r.get('type')=='orca_server_ready' and rp is not None:
   result['readiness']='ready';result['readinessPid']=rp
 except (ValueError,TypeError,AttributeError): pass
 if first[1][0]=='absent':result['readiness']='missing'
 result['stopRequest']='absent' if first[2][0]=='absent' else 'present' if first[2][0]=='read' else 'unverifiable'
 owners=[]
 for entry in first[3:5]:
  if entry[0]=='absent':owners.append(('clear',None,None));continue
  try:
   n=pid(json.loads(entry[1]).get('pid'));state=alive(n)
   owners.append(('live',n,state) if state=='LIVE' else ('clear',n,state) if state=='DEAD' else ('unverifiable',n,state))
  except (ValueError,TypeError,AttributeError):owners.append(('unverifiable',None,None))
 owner_states=[o[2] for o in owners]
 result['dataRootOwner']='live' if any(o[0]=='live' for o in owners) else 'clear' if all(o[0]=='clear' for o in owners) else 'unverifiable'
 result['ownerPid']=next((o[1] for o in owners if o[0]=='live'),None)
 result['activationFence']='open' if first[5][0]=='absent' else 'held'
 second=snapshot()
 stable=first==second and root==directory(paths[0]) and profile==directory(paths[1]) and live==alive(p)
 owner_stable=owner_states==[alive(o[1]) if o[1] is not None else None for o in owners]
 stable=stable and identity(interpreter)==identity(os.lstat('/usr/bin/python3'))
 if stable and owner_stable:result['liveness']=live
 else:result['dataRootOwner']='unverifiable';result['ownerPid']=None;result['activationFence']='unverifiable'
 if result['readiness']=='ready':result['stopAdmission']='pid-readiness-agree' if p==result['readinessPid'] else 'pid-readiness-mismatch'
# Observational evidence is not an admission fence; never authorize snapshot/start from diagnostics.
print(json.dumps(result))
`

export async function readManagedOrcadStopDiagnostics(
  options: OrcadSlotOptions,
  remoteDir: string
): Promise<OrcadManagedStopDiagnostics> {
  if (isWindowsRemoteHost(options.host)) {
    return { ...UNKNOWN, unavailableReason: 'unsupported-platform' }
  }
  const paths = [
    remoteDir,
    options.userDataDir,
    joinRemotePath(options.host, remoteDir, '.orcad-pid'),
    joinRemotePath(options.host, remoteDir, '.orcad-readiness'),
    joinRemotePath(options.host, remoteDir, '.orcad-stop-request'),
    joinRemotePath(options.host, options.userDataDir, ORCAD_LOCK_FILE_NAME),
    joinRemotePath(options.host, options.userDataDir, PRIMARY_RUNTIME_METADATA_FILE),
    orcadActivationFenceLockDir(options.host, options.remoteHome)
  ]
  const output = await execOrcadRemote(
    options,
    `[ -f /usr/bin/python3 ] && [ ! -L /usr/bin/python3 ] && ` +
      `python_owner=$(stat -c %u /usr/bin/python3 2>/dev/null || stat -f %u /usr/bin/python3) && ` +
      `python_mode=$(stat -c %a /usr/bin/python3 2>/dev/null || stat -f %Lp /usr/bin/python3) && ` +
      `[ "$python_owner" = 0 ] && [ "$((0$python_mode & 022))" = 0 ] && ` +
      `/usr/bin/python3 -I -S -c ${quotePosixShell(SCRIPT)} ${quotePosixShell(JSON.stringify(paths))}`
  ).catch(() => '')
  try {
    const result: unknown = JSON.parse(output)
    if (
      typeof result !== 'object' ||
      result === null ||
      !('exitConfirmed' in result) ||
      result.exitConfirmed !== false
    ) {
      return { ...UNKNOWN }
    }
    // The fixed system probe is the sole producer; validate shape before exposing host output.
    return Diagnostic.parse(result)
  } catch {
    return { ...UNKNOWN }
  }
}

import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
const Diagnostic = lazyZodSchema(() =>
  z.object({
    observationOnly: z.literal(true),
    unavailableReason: z.enum(['system-python-unavailable', 'unsupported-platform']).nullable(),
    recordedPid: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).nullable(),
    readinessPid: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).nullable(),
    readiness: z.enum(['ready', 'missing', 'unreadable']),
    runtimeSelection: z.enum(['selected', 'unverifiable']),
    stopRequest: z.enum(['present', 'absent', 'unverifiable']),
    liveness: z.enum(['LIVE', 'DEAD', 'UNKNOWN', 'NEVER_LAUNCHED']),
    dataRootOwner: z.enum(['clear', 'live', 'unverifiable']),
    ownerPid: z.number().int().positive().nullable(),
    activationFence: z.enum(['open', 'held', 'unverifiable']),
    exitConfirmed: z.literal(false),
    stopAdmission: z.enum([
      'runtime-unverifiable',
      'readiness-unverifiable',
      'pid-readiness-mismatch',
      'pid-readiness-agree'
    ])
  })
)
