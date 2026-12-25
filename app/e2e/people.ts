import type { ElectronApplication } from '@playwright/test'
import type { Person } from '../src/shared/types'

/** who was in a meeting, all at once: people change it one by one, and a test starts from the whole list */
export const setPeople = (app: ElectronApplication, id: string, people: Person[]) =>
  app.evaluate((_e, given) => { (globalThis as unknown as { __fake__: { people(v: unknown): void } }).__fake__.people(given) }, [id, people] as const)
