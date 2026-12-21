import Exa from 'exa-js'
import { ASSISTANT_MESSAGES } from '#shared/constants/assistant'
import { assistantSourceUrl } from '#shared/validation/assistant'

export interface WebSearch { key: string, baseURL?: string, text: string }

/** Solo el mensaje autorizado. Ni el historial ni los argumentos del modelo entran en esta frontera. */
export async function searchWeb({ key, baseURL, text }: WebSearch, signal?: AbortSignal) {
  try {
    signal?.throwIfAborted()
    const exa = new Exa(key, { baseURL, warnings: 'silent' })
    const { results } = await exa.search(text, {
      type: 'auto',
      objective: 'Find reliable sources that answer the user’s current question.',
      contents: { highlights: true },
    }, { signal, timeout: 15_000 })
    const sources: { title: string, url: string, highlights: string[] }[] = []
    let remaining = 6000 - Buffer.byteLength('{"sources":[]}')
    for (const result of results) {
      const url = assistantSourceUrl(result.url)
      if (!url || url.length > 1024) continue
      const title = result.title?.trim().slice(0, 180) || new URL(url).hostname
      const highlights = (result.highlights ?? []).slice(0, 2).map(value => value.slice(0, 400))
      const source = { title, url, highlights }
      const bytes = Buffer.byteLength(JSON.stringify(source)) + 1
      if (bytes > remaining) continue
      sources.push(source)
      remaining -= bytes
      if (sources.length === 20) break
    }
    return { sources }
  }
  catch {
    throw Object.assign(new Error(ASSISTANT_MESSAGES.webFailed), { name: '' })
  }
}
