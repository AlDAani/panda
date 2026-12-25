import { defineConfig } from '@playwright/test'

// How a test copy of Panda is started, hidden and apart from the person's own: e2e/electron.ts

// Runs happen where it's about midday, so none crosses midnight: the fake standup "in five minutes" stays today, and
// "today" in the app and in the test is the same day. Etc/GMT+N is UTC-N (the sign is flipped), with no daylight saving.
// Set once here; the workers and the app inherit it.
const toNoon = 12 - new Date().getUTCHours()
process.env.TZ ??= `Etc/GMT${toNoon > 0 ? '-' : '+'}${Math.abs(toNoon)}`

export default defineConfig({ testDir: 'e2e', timeout: 60_000, reporter: 'list',
  // GitHub's computers are slow and share their processor: a case that fails there gets one more try, and is listed as flaky
  retries: process.env.CI ? 1 : 0 })
