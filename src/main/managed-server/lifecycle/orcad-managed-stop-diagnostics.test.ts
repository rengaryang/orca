import { execFileSync } from 'node:child_process'
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import type * as ExecCommandModule from '../../ssh/remote-exec/remote-exec-command'
import type { OrcadHostTransport } from '../install/orcad-host-transport'
import { getRemoteHostPlatform } from '../../ssh/remote-host/ssh-remote-platform'
import { readManagedOrcadStopDiagnostics } from './orcad-managed-stop-diagnostics'
import type { OrcadSlotOptions } from '../activation/orcad-recovery-slot'
const fault = vi.hoisted(() => ({ python: '' }))

vi.mock('../../ssh/remote-exec/remote-exec-command', async (importOriginal) => ({
  ...(await importOriginal<typeof ExecCommandModule>()),
  execCommand: async (_conn: unknown, command: string) =>
    execFileSync(
      '/bin/sh',
      [
        '-c',
        command.replace(
          'paths=json.loads(sys.argv[1])',
          `paths=json.loads(sys.argv[1])\n${fault.python}`
        )
      ],
      { encoding: 'utf8' }
    )
}))
const roots: string[] = []
afterEach(() => {
  fault.python = ''
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true })
  }
})

it.skipIf(process.platform === 'win32')(
  'reports PID/readiness disagreement without stop, snapshot or state mutation',
  async () => {
    const root = mkdtempSync(join(tmpdir(), 'orcad-stop-diagnostics-'))
    roots.push(root)
    const remoteDir = join(root, 'slot')
    const userDataDir = join(root, 'profile')
    mkdirSync(remoteDir)
    mkdirSync(userDataDir)
    writeFileSync(join(remoteDir, '.orcad-pid'), `${process.pid}\n`)
    writeFileSync(
      join(remoteDir, '.orcad-readiness'),
      JSON.stringify({
        type: 'orca_server_ready',
        health: { pid: process.pid + 1, buildVersion: '0.1.0+old' }
      })
    )
    const diagnostic = await readManagedOrcadStopDiagnostics(
      {
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the transport is replaced by the real local shell executor.
        conn: {} as OrcadHostTransport,
        host: getRemoteHostPlatform('linux-x64'),
        remoteHome: root,
        userDataDir,
        nodePath: process.execPath,
        bindHost: '127.0.0.1',
        port: 0
      },
      remoteDir
    )
    expect(diagnostic.stopAdmission).toBe('pid-readiness-mismatch')
    expect(diagnostic.recordedPid).toBe(process.pid)
    expect(diagnostic.readinessPid).toBe(process.pid + 1)
    expect(diagnostic.exitConfirmed).toBe(false)
    expect(diagnostic.stopRequest).toBe('absent')
    expect(diagnostic.activationFence).toBe('open')
  }
)

function tree(path: string): unknown {
  const stat = lstatSync(path)
  return {
    inode: stat.ino,
    mode: stat.mode,
    mtime: stat.mtimeMs,
    value: stat.isDirectory()
      ? readdirSync(path)
          .sort()
          .map((name) => [name, tree(join(path, name))])
      : stat.isFile()
        ? readFileSync(path).toString('hex')
        : 'nonregular'
  }
}

it.skipIf(process.platform === 'win32')(
  'refuses hostile PID files and never changes the managed tree',
  async () => {
    const root = mkdtempSync(join(tmpdir(), 'orcad-hostile-diagnostics-'))
    roots.push(root)
    const slot = join(root, 'slot'),
      profile = join(root, 'profile')
    mkdirSync(slot)
    mkdirSync(profile)
    const options: OrcadSlotOptions = {
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the mocked shell executor reads this transport.
      conn: {} as OrcadHostTransport,
      host: getRemoteHostPlatform('linux-x64'),
      remoteHome: root,
      userDataDir: profile,
      nodePath: '/never-execute-slot',
      bindHost: '127.0.0.1',
      port: 0
    }
    const path = join(slot, '.orcad-pid')
    for (const kind of ['symlink', 'dangling', 'fifo', 'directory', 'oversize', 'malformed']) {
      if (kind === 'symlink') {
        symlinkSync('/dev/zero', path)
      } else if (kind === 'dangling') {
        symlinkSync(join(root, 'missing'), path)
      } else if (kind === 'fifo') {
        execFileSync('/usr/bin/mkfifo', [path])
      } else if (kind === 'directory') {
        mkdirSync(path)
      } else {
        writeFileSync(path, kind === 'oversize' ? '1'.repeat(65) : 'not-a-pid')
      }
      const before = tree(root)
      const result = await readManagedOrcadStopDiagnostics(options, slot)
      expect(result.recordedPid).toBeNull()
      expect(result.exitConfirmed).toBe(false)
      expect(tree(root)).toEqual(before)
      rmSync(path, { recursive: true })
    }
    writeFileSync(join(slot, 'orcad'), '#!/bin/sh\ntouch unexpected-mutation\n')
    writeFileSync(join(slot, '.orcad-readiness'), 'malformed-json')
    writeFileSync(join(slot, '.orcad-pid'), `${process.pid}\n`)
    const runtimeBefore = tree(root)
    const malformed = await readManagedOrcadStopDiagnostics(options, slot)
    expect(malformed.readiness).toBe('unreadable')
    expect(malformed.exitConfirmed).toBe(false)
    expect(tree(root)).toEqual(runtimeBefore)
    symlinkSync(slot, join(root, 'linked-slot'), 'junction')
    expect(
      (await readManagedOrcadStopDiagnostics(options, join(root, 'linked-slot'))).recordedPid
    ).toBeNull()
    const before = tree(root)
    expect(
      (
        await readManagedOrcadStopDiagnostics(
          { ...options, host: getRemoteHostPlatform('win32-x64') },
          slot
        )
      ).runtimeSelection
    ).toBe('unverifiable')
    expect(tree(root)).toEqual(before)
  }
)

it.skipIf(process.platform === 'win32')(
  'keeps stat races, short reads and concurrent starts observational',
  async () => {
    const root = mkdtempSync(join(tmpdir(), 'orcad-diagnostic-race-'))
    roots.push(root)
    const slot = join(root, 'slot'),
      profile = join(root, 'profile')
    mkdirSync(slot)
    mkdirSync(profile)
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the replaced executor only runs the fixed probe in a local shell.
    const conn = {} as OrcadHostTransport
    const options: OrcadSlotOptions = {
      conn,
      host: getRemoteHostPlatform('linux-x64'),
      remoteHome: root,
      userDataDir: profile,
      nodePath: '/never-run',
      bindHost: '127.0.0.1',
      port: 0
    }
    writeFileSync(join(profile, 'instance.lock'), JSON.stringify({ pid: process.pid }))
    writeFileSync(join(profile, 'orca-runtime.json'), JSON.stringify({ pid: process.pid + 100000 }))
    for (const injection of [
      'original_read=os.read\ndef short_read(fd,n):\n return original_read(fd,max(0,n-2))\nos.read=short_read',
      'original_read=os.read\ndef racing_read(fd,n):\n data=original_read(fd,n)\n os.utime(paths[2],ns=(1,1))\n return data\nos.read=racing_read',
      'calls=0\ndef concurrent_start(n,s):\n global calls\n calls+=1\n if calls==1: raise ProcessLookupError()\nos.kill=concurrent_start',
      `original_kill=os.kill\ndef owner_exit(n,s):\n if n==process_pid and owner_exit.calls>0: raise ProcessLookupError()\n owner_exit.calls+=1\n return original_kill(n,s)\nowner_exit.calls=0\nprocess_pid=${process.pid}\nos.kill=owner_exit`,
      `original_kill=os.kill\ndef pid_reuse(n,s):\n if n==reuse_pid:\n  pid_reuse.reuse_calls+=1\n  return None if pid_reuse.reuse_calls>1 else (_ for _ in ()).throw(ProcessLookupError())\n return original_kill(n,s)\npid_reuse.reuse_calls=0\nreuse_pid=${process.pid + 100000}\nos.kill=pid_reuse`
    ]) {
      writeFileSync(join(slot, '.orcad-pid'), `${process.pid}\n`)
      fault.python = injection
      const result = await readManagedOrcadStopDiagnostics(options, slot)
      expect(result.exitConfirmed).toBe(false)
      expect(result.observationOnly).toBe(true)
      if (injection.includes('concurrent_start') || injection.includes('owner_exit')) {
        expect(result.liveness).toBe('UNKNOWN')
      }
      if (injection.includes('pid_reuse')) {
        expect(result.dataRootOwner).toBe('unverifiable')
        expect(result.ownerPid).toBeNull()
        expect(result.activationFence).toBe('unverifiable')
      }
    }
    fault.python = ''
    mkdirSync(join(root, '.orca-remote'), { recursive: true })
    const before = tree(root)
    expect((await readManagedOrcadStopDiagnostics(options, slot)).exitConfirmed).toBe(false)
    expect(tree(root)).toEqual(before)
  }
)
