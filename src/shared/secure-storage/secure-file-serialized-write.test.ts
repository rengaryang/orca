import { mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import {
  createSerializedSecureFileWriter,
  writeSerializedSecureFile
} from './secure-file-serialized-write'
import { serializeSecureFileChange } from './secure-file-publication-order'

const roots: string[] = []
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})
async function target() {
  const root = await mkdtemp(join(tmpdir(), 'secure-publish-'))
  roots.push(root)
  return join(root, 'private', 'state.json')
}
function latch() {
  const { promise, resolve } = Promise.withResolvers<void>()
  return { promise, release: resolve }
}
function writer(renameFile: typeof rename, platform: NodeJS.Platform = 'darwin') {
  return createSerializedSecureFileWriter({
    platform,
    rename: renameFile,
    windowsDirectory: async () => true,
    windowsStage: async (path, contents, strict) => {
      expect(strict).toBe(true)
      await writeFile(path, contents, { flag: 'wx', mode: 0o600 })
      return true
    }
  })
}

it('serializes invocation order across writer instances and queued clears', async () => {
  const path = await target()
  const entered = latch()
  const resume = latch()
  const slow = writer(async (from, to) => {
    entered.release()
    await resume.promise
    await rename(from, to)
  })
  const first = slow(path, 'first')
  await entered.promise
  const second = writeSerializedSecureFile(path, 'second')
  resume.release()
  await Promise.all([first, second])
  expect(await readFile(path, 'utf8')).toBe('second')
  const clear = serializeSecureFileChange(path, () => rm(path, { force: true }))
  await clear
  await expect(readFile(path)).rejects.toMatchObject({ code: 'ENOENT' })
})

it('rechecks invalidation during rename and leaves no resurrected file or stage', async () => {
  const path = await target()
  const entered = latch()
  const resume = latch()
  let current = true
  let published = false
  const run = writer(async (from, to) => {
    entered.release()
    await resume.promise
    await rename(from, to)
  })(path, 'obsolete', {
    durable: true,
    shouldPublish: () => current,
    onPublished: () => {
      published = true
    }
  })
  await entered.promise
  current = false
  resume.release()
  expect(await run).toBe(false)
  expect(published).toBe(false)
  expect(await readdir(join(path, '..'))).toEqual([])
})

it('skips stale stages in queue and permits next writer after failure', async () => {
  const path = await target()
  expect(await writeSerializedSecureFile(path, 'skip', { shouldPublish: () => false })).toBe(false)
  await expect(
    writer(async () => {
      throw new Error('disk failed')
    })(path, 'bad')
  ).rejects.toThrow('disk failed')
  expect(await writeSerializedSecureFile(path, 'good', { durable: true })).toBe(true)
  expect(await readFile(path, 'utf8')).toBe('good')
  expect(await readdir(join(path, '..'))).toEqual(['state.json'])
})

it('Windows branch creates private stage before publish and rejects unavailable ACL', async () => {
  const path = await target()
  expect(await writer(rename, 'win32')(path, 'private')).toBe(true)
  expect(await readFile(path, 'utf8')).toBe('private')
  const deny = createSerializedSecureFileWriter({
    platform: 'win32',
    rename,
    windowsDirectory: async () => true,
    windowsStage: async () => false
  })
  await expect(deny(path, 'exposed')).rejects.toThrow('protection is unavailable')
  expect(await readFile(path, 'utf8')).toBe('private')
  expect(await readdir(join(path, '..'))).toEqual(['state.json'])
})
