// La letra guardada → HTML para el servicio de presentaciones, y el conteo de líneas (feature 006, research D4–D5).
import { describe, expect, it } from 'vitest'
import { countLines, lyricsToHtml } from '../../server/utils/lyrics-parser'

describe('lyricsToHtml y countLines', () => {
  it('reconstruye el formato del servicio con el texto escapado', () => {
    expect(lyricsToHtml([['l1', 'l2'], ['l3']])).toBe('<div class="lyric-original"><p>l1<br>l2</p><p>l3</p></div>')
    expect(lyricsToHtml([['<script>alert("x")</script> & \'y\'']])).toBe('<div class="lyric-original"><p>&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;y&#39;</p></div>')
  })

  it('una letra sin estrofas es un contenedor vacío', () => {
    expect(lyricsToHtml([])).toBe('<div class="lyric-original"></div>')
  })

  it('cuenta las líneas de todas las estrofas', () => {
    expect(countLines([['a', 'b'], ['c'], []])).toBe(3)
    expect(countLines([])).toBe(0)
  })
})
