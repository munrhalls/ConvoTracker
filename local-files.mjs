import { renameSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join, resolve } from 'node:path'

// How many logs the running scan has read, for the line that a waiting reader sees.
export const progress = { done: 0, total: 0 }

// Everything that differs between Windows, macOS and Linux about local files is here.
export const windows = process.platform === 'win32'

// Both tools let their folder be moved with a variable, and use it on every system.
export const claudeHome = () => resolve(process.env.CLAUDE_CONFIG_DIR || join(homedir(),'.claude'))
export const codexHome = () => resolve(process.env.CODEX_HOME || join(homedir(),'.codex'))

// Windows PowerShell and some Windows editors put a byte order mark first.
export const parseJson = text => JSON.parse(text.replace(/^\uFEFF/,''))

// A path the reader can paste: Windows Explorer does not know ~.
export function shown(path, home = homedir(), win = windows) {
  const rest = path.slice(home.length)
  return path.startsWith(home) && /^[\\/]/.test(rest) ? (win ? '%USERPROFILE%' : '~')+rest : path
}

// Someone with only one of the two tools has no folder for the other. A folder that goes away
// is skipped. One that may not be opened is reported, and the others are still read.
export async function logFiles(root, provider, findings) {
  const files = []
  async function list(folder) {
    const items = await readLog(() => readdir(join(root,folder),{ withFileTypes:true }),provider,folder || basename(root),findings,'unreadable-folder')
    for (const item of items ?? []) {
      const path = join(folder,item.name)
      if (item.isDirectory()) await list(path)
      else files.push(path)
    }
  }
  await list('')
  progress.total += files.filter(f => f.endsWith('.jsonl')).length
  return files
}

// Claude Code deletes old logs, also during a scan: a log that is gone is not an error.
// One that cannot be opened, or is too large to read, is reported.
const TOO_LARGE = ['ERR_STRING_TOO_LONG','ERR_FS_FILE_TOO_LARGE']
export async function readLog(read, provider, trace, findings, rule = 'unreadable-log') {
  try { return await read() } catch (error) {
    if (!error.syscall && !TOO_LARGE.includes(error.code)) throw error
    if (error.code !== 'ENOENT') findings.push({ provider, trace, rule })
  }
}

// On Windows a virus scanner, search index or sync tool can hold a file for a moment,
// and then it cannot be replaced. Try for about a second.
export function replaceFile(temp, file, rename = renameSync, win = windows) {
  for (let tries = 1; ; tries++) {
    try { return rename(temp,file) } catch (error) {
      if (!win || tries === 10 || !['EPERM','EACCES','EBUSY'].includes(error.code)) throw error
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,20*tries)
    }
  }
}
