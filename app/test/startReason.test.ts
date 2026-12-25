import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { AI_APP_ARG, startArgs, startReason } from '../src/main/startReason'

const env = {}

describe('why Panda started', () => {
  it('is an AI app when its panda-mcp says so', () => {
    expect(startReason({ argv: ['Panda.exe', '--hidden', AI_APP_ARG], env })).toBe('ai-app')
    expect(startReason({ argv: ['Panda'], env: { PANDA_STARTED_BY: 'ai-app' } })).toBe('ai-app')
  })
  it('is login for the login item (--hidden on Windows and Linux, the Mac says so itself)', () => {
    expect(startReason({ argv: ['Panda.exe', '--hidden'], env })).toBe('login')
    expect(startReason({ argv: ['Panda'], env, openedAtLogin: true })).toBe('login')
  })
  it('is an update when the installer opens it again', () => {
    expect(startReason({ argv: ['Panda.exe', '--updated'], env })).toBe('update')
  })
  it('is the person otherwise (a shortcut, the Start menu, a notification clicked after quitting)', () => {
    expect(startReason({ argv: ['Panda.exe'], env })).toBe('user')
    expect(startReason({ argv: ['Panda.exe', '--allow-file-access-from-files'], env })).toBe('user')
  })
  it('logs the switches it was given, never a path', () => {
    expect(startArgs(['C:\\Users\\sam\\AppData\\Local\\Programs\\panda\\Panda.exe', '--hidden', AI_APP_ARG, 'C:\\Users\\sam\\file.txt', '--x=/home/sam/a'])).toBe(`--hidden ${AI_APP_ARG} --x`)
    expect(startArgs(['Panda'])).toBe('none')
  })
  it('is what both panda-mcp helpers pass when they start Panda', () => {
    for (const f of ['native/panda-mcp-relay/src/main.rs', 'native/panda-mcp/main.swift']) expect(readFileSync(join(__dirname, '..', f), 'utf8')).toContain(`"${AI_APP_ARG}"`)
  })
})
