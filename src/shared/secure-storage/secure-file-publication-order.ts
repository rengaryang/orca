import { resolve } from 'node:path'

const changes = new Map<string, Promise<void>>()

/** Reads and clears that must exclude an in-flight publish use the same path queue. */
export function serializeSecureFileChange<T>(path: string, run: () => Promise<T>): Promise<T> {
  const absolute = resolve(path)
  const key = process.platform === 'win32' ? absolute.toLowerCase() : absolute
  const next = (changes.get(key) ?? Promise.resolve()).then(run)
  const settled = next.then(
    () => {},
    () => {}
  )
  changes.set(key, settled)
  void settled.then(() => {
    if (changes.get(key) === settled) {
      changes.delete(key)
    }
  })
  return next
}
