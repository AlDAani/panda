import type { Reporter, TestCase, TestModule } from 'vitest/node'

const first = (message = '') => message.split('\n')[0].slice(0, 300)
const at = (test: TestCase) => test.result().errors?.[0]?.stacks?.[0]?.line

/** The failures once more as the last thing in the log, a line or two each: on GitHub what vitest says of them is thousands of lines long. */
export default class Failures implements Reporter {
  onTestRunEnd(modules: ReadonlyArray<TestModule>, unhandled: ReadonlyArray<{ message?: string }> = []) {
    const lines: string[] = []
    for (const m of modules) {
      for (const e of m.errors()) lines.push(`${m.relativeModuleId}\n    ${first(e.message)}`)
      for (const t of m.children.allTests('failed')) lines.push(`${m.relativeModuleId}${at(t) ? `:${at(t)}` : ''} ${t.fullName}\n    ${first(t.result().errors?.[0]?.message)}`)
    }
    for (const e of unhandled) lines.push(`outside of any test\n    ${first(e.message)}`)
    if (lines.length) console.log(`\nFAILED, ${lines.length} in all:\n${lines.join('\n')}`)
  }
}
