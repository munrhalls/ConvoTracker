import { existsSync, renameSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

// Everything that differs between Windows, macOS and Linux about local files is here.
export const windows = process.platform === 'win32'

// Both tools let their folder be moved with a variable, and use it on every system.
export const claudeHome = () => resolve(process.env.CLAUDE_CONFIG_DIR || join(homedir(),'.claude'))
export const codexHome = () => resolve(process.env.CODEX_HOME || join(homedir(),'.codex'))

// A path the reader can paste: Windows Explorer does not know ~.
export function shown(path, home = homedir(), win = windows) {
  const rest = path.slice(home.length)
  return path.startsWith(home) && /^[\\/]/.test(rest) ? (win ? '%USERPROFILE%' : '~')+rest : path
}

// Someone with only one of the two tools has no folder for the other.
// A folder that goes away during the listing is listed again, so it never hides the rest.
export async function logFiles(root) {
  for (let tries = 1; ; tries++) {
    try { return await readdir(root,{ recursive:true }) } catch (error) {
      if (error.code === 'ENOENT' && !existsSync(root)) return []
      if (error.code !== 'ENOENT' || tries === 3) throw error
    }
  }
}

// Claude Code deletes old logs, also during a scan: a log that is gone is not an error.
// One that cannot be opened is reported, and the others are still read.
export async function readLog(read, provider, trace, findings) {
  try { return await read() } catch (error) {
    if (!error.syscall) throw error
    if (error.code !== 'ENOENT') findings.push({ provider, trace, rule:'unreadable-log' })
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
