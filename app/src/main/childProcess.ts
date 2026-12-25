import * as node from 'node:child_process'
import { EventEmitter } from 'node:events'
import { Readable, Writable } from 'node:stream'

/**
 * Starting a program that something may be holding. Node tells five refusals (not there, no access, too many open) as an
 * 'error' event and throws every other one at the caller: on Windows a program a scanner holds, or one the company's
 * rules block. Here each of them is the event, so whoever starts a program handles one way of failing.
 */
export const spawn = ((file: string, args: string[], options: node.SpawnOptions) => {
  try { return node.spawn(file, args, options) } catch (e) { return notStarted(e, options) }
}) as typeof node.spawn

/** The same for one that is run to its end: the answer has the error. */
export const execFile = (file: string, args: string[], options: node.ExecFileOptions, done: (error: node.ExecFileException | null, stdout: string, stderr: string) => void): node.ChildProcess => {
  try { return node.execFile(file, args, options as node.ExecFileOptionsWithStringEncoding, done) } catch (e) {
    const child = notStarted(e, {})
    child.once('error', (error) => done(error as node.ExecFileException, '', ''))
    return child
  }
}

/** What Node gives for a program that is not there: no pid, empty pipes, then 'error' and 'close'. */
function notStarted(error: unknown, options: node.SpawnOptions): node.ChildProcess {
  const kind = (i: number) => (Array.isArray(options.stdio) ? options.stdio[i] : options.stdio) ?? 'pipe'
  const out = (i: number) => (kind(i) === 'pipe' ? Readable.from([]) : null)
  const child = Object.assign(new EventEmitter(), {
    pid: undefined, exitCode: -1, signalCode: null, killed: false, connected: false,
    stdin: kind(0) === 'pipe' ? new Writable({ write: (_chunk, _encoding, done) => done() }) : null, stdout: out(1), stderr: out(2),
    kill: () => false, ref() {}, unref() {},
  }) as unknown as node.ChildProcess
  // apart: an 'error' nobody listens to throws, and what waits for the end still has to hear of it
  process.nextTick(() => child.emit('error', error))
  setImmediate(() => child.emit('close', -1, null))
  return child
}
