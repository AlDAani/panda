/**
 * Names Panda 1.0.0 left on people's disks and in the settings of their AI apps, from the app it came from. Each of them
 * is still read, and nothing new is called so. Scripts read this file as it is, so it imports nothing.
 */

/** the library, until main/database.ts renames it, and in every backup of format 1 (main/backup.ts) */
export const OLD_DATABASE = 'yogurt.db'
/** whose file it is, in Markdown that the folder export wrote (frontMatter.ts) */
export const OLD_NOTE_ID = 'yogurt-id'
/** the helper AI apps were told to start: a link in the finished app (scripts/after-pack.cjs, scripts/check.mjs) */
export const OLD_MCP_HELPER = 'yogurt-mcp'
