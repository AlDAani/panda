/** fetch, asked again when the line breaks: a connection kept open through a long build has been closed by the other side meanwhile. */
export async function ask(url, init, { get = fetch, tries = 4, pause = 1500 } = {}) {
  for (let i = 1; ; i++) {
    try { return await get(url, init) } catch (e) { if (i === tries) throw e }
    await new Promise((r) => setTimeout(r, pause))
  }
}
