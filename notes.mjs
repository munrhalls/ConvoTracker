import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { parseJson, replaceFile } from './local-files.mjs'

const directory = new URL('./data/', import.meta.url)
const file = new URL('notes.json', directory)

export function readNotes() {
  let text
  try {
    text = readFileSync(file, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return {}
    throw error
  }
  const notes = parseJson(text)
  if (!notes || typeof notes !== 'object' || Array.isArray(notes) ||
      !Object.values(notes).every(value => typeof value === 'string')) {
    throw new Error('Invalid notes file')
  }
  return notes
}

// Keep read, edit and rename together so simultaneous saves cannot overwrite
// unrelated keys. A failed write leaves the previous file intact.
export function saveNote(key, text) {
  if (typeof text !== 'string' || typeof key !== 'string' ||
      !/^(?:\d{4}-\d{2}-\d{2}|(?:Claude Code|Codex):[\w-]+:\d+)$/.test(key)) return false
  const notes = readNotes()
  if (text.trim()) notes[key] = text
  else delete notes[key]
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const temp = new URL('notes.json.tmp', directory)
  writeFileSync(temp, JSON.stringify(notes, null, 2) + '\n', { mode: 0o600, flush: true })
  replaceFile(temp, file)
  return true
}
