import { test } from 'node:test'
import { readClaude } from '../../claude.mjs'
import { claudeCalls } from '../helpers.mjs'
import { compareWithLogs, folder } from './compare.mjs'

const root = folder(process.env.CLAUDE_CONFIG_DIR,'.claude','projects')
test('every Claude Code call on this computer equals its log lines',{ skip:root.missing },t =>
  compareWithLogs(t,root.path,/\.jsonl$/,readClaude,claudeCalls,call => call.id))
