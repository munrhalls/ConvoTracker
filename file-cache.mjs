import { stat } from 'node:fs/promises'
import { progress } from './local-files.mjs'

const files = new Map()

// Parse a log again only when it changed. Unlike the modified time, ctime cannot
// be set back. Stat first: a write during the read
// then leaves an old stamp, and the next scan reads the file again.
// The result is shared between scans, so callers must not modify it.
export async function parsed(path, parse) {
  progress.done++
  const { size, ctimeNs } = await stat(path, { bigint: true })
  const stamp = size + ':' + ctimeNs
  let file = files.get(path)
  if (file?.stamp !== stamp) {
    const findings = []
    file = { stamp, findings, value: await parse(findings) }
    files.set(path, file)
  }
  return file
}
