// Motor de audio del panel de sonidos: el único archivo que conoce howler.js (`architecture.spec.ts`). howler solo existe
// en el navegador y se carga con `import()` dinámico la primera vez que se crea un sonido, así no viaja en el JS inicial
// de ninguna ruta. Usa Web Audio (`html5: false`): el archivo se descarga y decodifica entero, así el sonido empieza sin
// espera y varios pueden sonar a la vez. La URL es `/api/files/:id/content` (302 a la URL firmada del bucket).

type HowlerModule = typeof import('howler')

let loading: Promise<HowlerModule> | null = null

function howler(): Promise<HowlerModule> {
  loading ??= import('howler').catch((error: unknown) => {
    // Un fallo de red al traer el chunk no se queda guardado: el siguiente intento lo vuelve a pedir.
    loading = null
    throw error
  })
  return loading
}

export interface SoundEvents {
  /** El audio se descargó y decodificó. */
  onLoad: () => void
  /** No se pudo descargar o decodificar (red, 404 del archivo, formato). */
  onLoadError: () => void
  onPlay: () => void
  /** No se pudo reproducir (p. ej. audio bloqueado por el navegador). */
  onPlayError: () => void
  /** Llegó al final por sí solo. */
  onEnd: () => void
  /** Se detuvo (también un `play()` que esperaba la carga y se canceló). */
  onStop: () => void
}

/** Un sonido del panel con una sola instancia: tocar otra vez reanuda, no superpone. */
export interface SoundHandle {
  /** Empieza desde el principio o reanuda donde se pausó. Si aún no carga, empieza al terminar de cargar. */
  play: () => void
  pause: () => void
  /** Silencia y vuelve al principio. */
  stop: () => void
  /** Segundos transcurridos (0 si no suena ni está en pausa). */
  position: () => number
  loaded: () => boolean
  /** Libera el audio decodificado. */
  unload: () => void
}

/**
 * Crea el sonido; con `preload` empieza a descargarlo ya, si no, al primer `play()`. La reproducción pedida antes de que
 * cargue se guarda aquí (`wanted`) y no en la cola de howler: con `preload: false` howler encola el `play()` pero no
 * empieza la descarga, y su cola no sabe cancelar (un `stop` encolado sonaría un instante antes de detenerse).
 */
export async function createSound(src: string, format: string, preload: boolean, events: SoundEvents): Promise<SoundHandle> {
  const { Howl } = await howler()
  /** Id de la instancia en curso (reproduciendo o en pausa); `null` = parado. */
  let current: number | null = null
  /** Se pidió reproducir y el audio aún no carga: empieza al cargar (`onload`), salvo que se cancele antes. */
  let wanted = false
  const howl = new Howl({
    src: [src],
    format: [format],
    html5: false,
    preload,
    onload: () => {
      events.onLoad()
      if (!wanted) return
      wanted = false
      current = howl.play()
    },
    onloaderror: () => {
      current = null
      wanted = false
      events.onLoadError()
    },
    onplay: () => events.onPlay(),
    onplayerror: () => {
      current = null
      events.onPlayError()
    },
    onend: () => {
      current = null
      events.onEnd()
    },
    onstop: () => events.onStop(),
  })
  return {
    play: () => {
      if (current !== null) {
        howl.play(current)
        return
      }
      if (howl.state() === 'loaded') {
        current = howl.play()
        return
      }
      wanted = true
      // Solo si nadie la empezó: `load()` de howler no revisa si ya hay una descarga en curso y la repetiría.
      if (howl.state() === 'unloaded') howl.load()
    },
    pause: () => {
      if (current !== null) howl.pause(current)
    },
    stop: () => {
      if (wanted) {
        // Cancelado antes de cargar: no llega a sonar (la descarga sigue y queda lista para el próximo toque).
        wanted = false
        events.onStop()
        return
      }
      if (current !== null) howl.stop(current)
      current = null
    },
    position: () => {
      if (current === null) return 0
      const seconds = howl.seek(current)
      return typeof seconds === 'number' && Number.isFinite(seconds) ? seconds : 0
    },
    loaded: () => howl.state() === 'loaded',
    unload: () => {
      current = null
      wanted = false
      howl.unload()
    },
  }
}

/** Volumen global (0–1) de todos los sonidos. */
export async function setMasterVolume(volume: number): Promise<void> {
  const { Howler } = await howler()
  Howler.volume(Math.min(1, Math.max(0, volume)))
}
