// Texto que aparece poco a poco (port de `useTextStream` de prompt-kit, `ChatResponseStream`): un texto completo se revela
// como máquina de escribir o por palabras que se desvanecen; un `AsyncIterable<string>` (p. ej. el `textStream` del AI SDK)
// se muestra a medida que llega. Con movimiento reducido un texto completo aparece de una vez.
import type { MaybeRefOrGetter } from 'vue'

export type TextStreamMode = 'typewriter' | 'fade'
export type TextStreamSource = string | AsyncIterable<string>

export interface TextStreamOptions {
  mode?: MaybeRefOrGetter<TextStreamMode>
  /** 1 (más lento) a 100 (más rápido). */
  speed?: MaybeRefOrGetter<number>
  /** Caracteres por cuadro en modo máquina de escribir; manda sobre `speed`. */
  characterChunkSize?: MaybeRefOrGetter<number | undefined>
  /** Pausa entre cuadros o entre palabras, en ms; manda sobre `speed`. */
  segmentDelay?: MaybeRefOrGetter<number | undefined>
  /** Duración del desvanecido de cada palabra, en ms; manda sobre `speed`. */
  fadeDuration?: MaybeRefOrGetter<number | undefined>
  onComplete?: () => void
  onError?: (error: unknown) => void
}

export interface TextSegment { text: string, index: number }

const clampSpeed = (speed: number) => Math.min(100, Math.max(1, speed))

/** Palabras y espacios de `text`, en orden (los espacios cuentan como segmento para conservarlos). */
export function textSegments(text: string): TextSegment[] {
  const Segmenter = (globalThis.Intl as { Segmenter?: typeof Intl.Segmenter }).Segmenter
  const parts = Segmenter
    ? Array.from(new Segmenter(undefined, { granularity: 'word' }).segment(text), s => s.segment)
    : text.split(/(\s+)/).filter(Boolean)
  return parts.map((part, index) => ({ text: part, index }))
}

export function useTextStream(source: MaybeRefOrGetter<TextStreamSource>, options: TextStreamOptions = {}) {
  const displayedText = ref('')
  const isComplete = ref(false)
  const segments = shallowRef<TextSegment[]>([])
  const reducedMotion = usePreferredReducedMotion()

  const mode = () => toValue(options.mode) ?? 'typewriter'
  const speed = () => clampSpeed(toValue(options.speed) ?? 20)

  const chunkSize = () => {
    const custom = toValue(options.characterChunkSize)
    if (typeof custom === 'number') return Math.max(1, custom)
    if (mode() === 'fade' || speed() < 25) return 1
    return Math.max(1, Math.round((speed() - 25) / 10))
  }
  const segmentDelay = () => {
    const custom = toValue(options.segmentDelay)
    return typeof custom === 'number' ? Math.max(0, custom) : Math.max(1, Math.round(100 / Math.sqrt(speed())))
  }
  const fadeDuration = () => {
    const custom = toValue(options.fadeDuration)
    return typeof custom === 'number' ? Math.max(10, custom) : Math.round(1000 / Math.sqrt(speed()))
  }

  let index = 0
  let frame: number | null = null
  let run = 0

  function show(text: string) {
    displayedText.value = text
    if (mode() === 'fade') segments.value = textSegments(text)
  }

  function complete() {
    if (isComplete.value) return
    isComplete.value = true
    options.onComplete?.()
  }

  function cancelFrame() {
    if (frame !== null) cancelAnimationFrame(frame)
    frame = null
  }

  function typewrite(text: string) {
    if (reducedMotion.value === 'reduce') {
      index = text.length
      show(text)
      complete()
      return
    }
    let last = 0
    const step = (time: number) => {
      if (time - last < segmentDelay()) {
        frame = requestAnimationFrame(step)
        return
      }
      last = time
      index = Math.min(index + chunkSize(), text.length)
      show(text.slice(0, index))
      if (index < text.length) frame = requestAnimationFrame(step)
      else {
        frame = null
        complete()
      }
    }
    frame = requestAnimationFrame(step)
  }

  async function consume(stream: AsyncIterable<string>, current: number) {
    let text = ''
    try {
      for await (const chunk of stream) {
        if (current !== run) return
        text += chunk
        show(text)
      }
      if (current === run) complete()
    }
    catch (error) {
      if (current !== run) return
      complete()
      options.onError?.(error)
    }
  }

  function reset() {
    run++
    cancelFrame()
    index = 0
    displayedText.value = ''
    segments.value = []
    isComplete.value = false
  }

  function start() {
    reset()
    const value = toValue(source)
    if (typeof value === 'string') typewrite(value)
    else void consume(value, run)
  }

  function pause() {
    cancelFrame()
  }

  function resume() {
    const value = toValue(source)
    if (typeof value === 'string' && !isComplete.value && frame === null) typewrite(value)
  }

  // Solo en el navegador: en el servidor no hay cuadros de animación y el texto empieza vacío.
  onMounted(() => watch(() => toValue(source), start, { immediate: true }))
  onScopeDispose(() => {
    run++
    cancelFrame()
  })

  return { displayedText, isComplete, segments, fadeDuration, segmentDelay, reset, start, pause, resume }
}
