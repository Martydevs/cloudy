// Duración de un audio elegido en el navegador, antes de subirlo: se lee de sus metadatos con un `<audio>` sobre una URL
// local del archivo (nada sale del equipo). Sirve para el límite de 2 h del panel de sonidos y para mostrar el tiempo.

/** Plazo para leer los metadatos: un archivo dañado puede no avisar nunca. */
export const AUDIO_METADATA_TIMEOUT_MS = 10_000

/**
 * Milisegundos del audio, o `null` si el navegador no lo puede leer. Nunca rechaza. Con `signal`, abortar suelta el
 * `<audio>` y la URL local al momento (responde `null`) en vez de esperar el plazo.
 */
export function measureAudioDuration(file: Blob, timeout = AUDIO_METADATA_TIMEOUT_MS, signal?: AbortSignal): Promise<number | null> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve(null)
    const url = URL.createObjectURL(file)
    const audio = new Audio()
    audio.preload = 'metadata'
    const timer = setTimeout(() => done(null), timeout)
    let settled = false
    function done(value: number | null) {
      if (settled) return
      settled = true
      clearTimeout(timer)
      audio.removeAttribute('src')
      URL.revokeObjectURL(url)
      resolve(value)
    }
    audio.addEventListener('loadedmetadata', () => {
      const seconds = audio.duration
      done(Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1000) : null)
    }, { once: true })
    audio.addEventListener('error', () => done(null), { once: true })
    signal?.addEventListener('abort', () => done(null), { once: true })
    audio.src = url
  })
}
