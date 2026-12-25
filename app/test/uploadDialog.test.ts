import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'

vi.mock('../src/renderer/src/components/Modal', () => ({ Modal: ({ children }: { children: ReactNode }) => createElement('div', null, children) }))
import { AudioUploadDialog } from '../src/renderer/src/components/AudioUpload'
import type { AudioUploadStatus } from '../src/shared/audioUpload'

afterEach(() => vi.unstubAllGlobals())
it('says why a file could not be read, and not that something went wrong', () => {
  vi.stubGlobal('window', { panda: { os: 'win32', platform: 'win32', capabilities: {}, settings: {} } })
  const said = (error?: AudioUploadStatus['error']) => /role="alert">([^<]*)</.exec(renderToStaticMarkup(createElement(AudioUploadDialog, {
    file: { token: 't', name: 'Call.mov', title: 'Call', modifiedAt: 0 } as never, status: error && { phase: 'error', error } as AudioUploadStatus, onStart() {}, onCancel() {} })))?.[1]
  expect(said('silent')).toBe('This file has no sound.')
  expect(said('format')).toBe('Panda can’t read the sound in this file. Save it as MP3 or WAV and try again.')
  expect(said('busy')).toBe('Stop the recording first'); expect(said('read')).toMatch(/couldn’t read this audio file/); expect(said()).toBeUndefined()
})
