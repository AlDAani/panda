/** fetch, asked again when the line breaks: a connection kept open through a long build has been closed by the other side meanwhile. */
export async function ask(url, init, { get = fetch, tries = 4, pause = 1500 } = {}) {
  for (let i = 1; ; i++) {
    try { return await get(url, init) } catch (e) { if (i === tries) throw e }
    await new Promise((r) => setTimeout(r, pause))
  }
}

/** A file a build needs. A server that is busy for a moment (429, 5xx) or a broken line is asked again after a longer and longer pause; undefined, with the reason said, when it never came. */
export async function fetched(url, { get = fetch, tries = 6, pause = 3000 } = {}) {
  let why
  for (let i = 0; i < tries; i++) {
    if (i) await new Promise((r) => setTimeout(r, pause * i))
    try {
      const res = await get(url)
      if (res.ok) return Buffer.from(await res.arrayBuffer())
      why = `HTTP ${res.status}`
    } catch (e) { why = e.cause?.code ?? e.message }
  }
  console.error(`${url}: ${why}, asked ${tries} times`)
}
