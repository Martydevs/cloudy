// Reglas compartidas del panel de sonidos: límites de nombre, categoría, audio y packs; categorías iguales sin distinguir
// mayúsculas ni acentos; tono y forma de onda estables; formato del tiempo.
import { describe, expect, it } from 'vitest'
import {
  SOUNDBOARD_MESSAGES,
  SOUND_ACCEPT,
  SOUND_CATEGORY_TONES,
  SOUND_INSTANT_MAX_BYTES,
  SOUND_INSTANT_MAX_MS,
  SOUND_MAX_BYTES,
  SOUND_MAX_COUNT,
  SOUND_MAX_DURATION_MS,
  SOUND_PACK_MAX_SOUNDS,
  SOUND_PLAYER_SKIP_S,
  SOUND_PRELOAD_BUDGET_MS,
  SOUND_TRASH_MAX,
  SOUND_WAVEFORM_BARS,
} from '../../shared/constants/soundboard'
import { REQUIRED_MESSAGE, maxMessage } from '../../shared/validation/core'
import {
  categoryKey,
  categoryTone,
  foldText,
  formatSoundProgress,
  formatSoundTime,
  isLongSound,
  normalizeCategory,
  resolveCategory,
  soundFileProblem,
  soundInput,
  soundMatches,
  soundPackInput,
  soundPackRename,
  soundPackSoundsInput,
  soundTrashInput,
  waveformBars,
} from '../../shared/validation/soundboard'
import { UUID, UUID2 } from './helpers/nitro'

const ids = (n: number) => Array.from({ length: n }, (_, i) => `${UUID.slice(0, -3)}${String(i).padStart(3, '0')}`)
const errorsOf = (res: { ok: boolean, errors?: Record<string, string> }) => (res.ok ? {} : res.errors)

describe('constantes', () => {
  it('fija los límites del cambio', () => {
    expect(SOUND_MAX_BYTES).toBe(250 * 1024 * 1024)
    expect(SOUND_MAX_DURATION_MS).toBe(2 * 60 * 60 * 1000)
    expect(SOUND_INSTANT_MAX_MS).toBe(30_000)
    expect(SOUND_PLAYER_SKIP_S).toBe(15)
    expect(SOUND_MAX_COUNT).toBe(300)
    expect(SOUND_PACK_MAX_SOUNDS).toBe(100)
    expect(SOUND_TRASH_MAX).toBe(100)
    expect(SOUND_PRELOAD_BUDGET_MS).toBe(180_000)
    expect(SOUND_ACCEPT).toBe('.mp3,.wav,.m4a,.aac,.ogg')
    expect(SOUND_CATEGORY_TONES).not.toContain('warning')
    expect(SOUND_CATEGORY_TONES).not.toContain('error')
  })
})

describe('categorías', () => {
  it('normalizeCategory recorta y junta espacios', () => {
    expect(normalizeCategory('  Juegos   de \t mesa ')).toBe('Juegos de mesa')
  })

  it('categoryKey ignora mayúsculas, acentos y espacios', () => {
    expect(categoryKey(' Animación ')).toBe(categoryKey('animacion'))
    expect(categoryKey('JUEGOS')).toBe('juegos')
    expect(categoryKey('Ñandú')).toBe('nandu')
    expect(foldText('Canción')).toBe('cancion')
  })

  it('resolveCategory reutiliza la escritura guardada', () => {
    expect(resolveCategory('juegos', ['Comedia', 'Juegos'])).toBe('Juegos')
    expect(resolveCategory(' celebracion ', ['Celebración'])).toBe('Celebración')
    expect(resolveCategory('  Nueva   categoría ', ['Juegos'])).toBe('Nueva categoría')
  })

  it('categoryTone es estable y no depende de mayúsculas ni acentos', () => {
    expect(categoryTone('Juegos')).toBe(categoryTone('juegos'))
    expect(categoryTone('Animación')).toBe(categoryTone('animacion'))
    expect(SOUND_CATEGORY_TONES).toContain(categoryTone('Comedia'))
    const tones = new Set(['Juegos', 'Comedia', 'Celebraciones', 'Suspenso', 'Animales', 'Naturaleza', 'Transiciones'].map(categoryTone))
    expect(tones.size).toBeGreaterThan(1)
  })
})

describe('búsqueda', () => {
  it('soundMatches busca en nombre y categoría sin distinguir mayúsculas ni acentos', () => {
    expect(soundMatches('aplau', 'Aplausos', 'Juegos')).toBe(true)
    expect(soundMatches('CELEBRACION', 'Fanfarria', 'Celebración')).toBe(true)
    expect(soundMatches('leon', 'León', 'Animales')).toBe(true)
    expect(soundMatches('xyz', 'León', 'Animales')).toBe(false)
    expect(soundMatches('', 'León')).toBe(true)
    expect(soundMatches(null, 'León')).toBe(true)
    expect(soundMatches('a', null, undefined)).toBe(false)
  })
})

describe('forma de onda y tiempo', () => {
  it('waveformBars es estable por id y queda entre 0.2 y 1', () => {
    const bars = waveformBars(UUID)
    expect(bars).toHaveLength(SOUND_WAVEFORM_BARS)
    expect(waveformBars(UUID)).toEqual(bars)
    expect(waveformBars(UUID2)).not.toEqual(bars)
    for (const bar of bars) {
      expect(bar).toBeGreaterThanOrEqual(0.2)
      expect(bar).toBeLessThanOrEqual(1)
    }
    expect(waveformBars('', 5)).toHaveLength(5)
  })

  it('formatSoundTime da m:ss; la duración redondea hacia arriba', () => {
    expect(formatSoundTime(0)).toBe('0:00')
    expect(formatSoundTime(3_400)).toBe('0:03')
    expect(formatSoundTime(400, 'ceil')).toBe('0:01')
    expect(formatSoundTime(5_000, 'ceil')).toBe('0:05')
    expect(formatSoundTime(65_000)).toBe('1:05')
    expect(formatSoundTime(-5)).toBe('0:00')
    expect(formatSoundTime(Number.NaN)).toBe('0:00')
    // Desde una hora, `h:mm:ss`.
    expect(formatSoundTime(3_599_999)).toBe('59:59')
    expect(formatSoundTime(3_600_000)).toBe('1:00:00')
    expect(formatSoundTime(6_330_400)).toBe('1:45:30')
    expect(formatSoundTime(7_200_000, 'ceil')).toBe('2:00:00')
    expect(formatSoundTime(3_599_100, 'ceil')).toBe('1:00:00')
  })
})

describe('soundFileProblem', () => {
  it('revisa tipo, tamaño y, si ya se midió, duración', () => {
    expect(soundFileProblem({ name: 'aplausos.MP3', size: 1000 })).toBeNull()
    expect(soundFileProblem({ name: 'a.wav', size: SOUND_MAX_BYTES }, SOUND_MAX_DURATION_MS)).toBeNull()
    expect(soundFileProblem({ name: 'a.mp4', size: 1000 })).toBe('type')
    expect(soundFileProblem({ name: 'sin-extension', size: 1000 })).toBe('type')
    expect(soundFileProblem({ name: 'a.ogg', size: SOUND_MAX_BYTES + 1 })).toBe('size')
    expect(soundFileProblem({ name: 'a.ogg', size: 0 })).toBe('size')
    expect(soundFileProblem({ name: 'a.m4a', size: 10 }, SOUND_MAX_DURATION_MS + 1)).toBe('duration')
    expect(soundFileProblem({ name: 'a.aac', size: 10 }, 0)).toBe('duration')
    expect(soundFileProblem({ name: 'a.aac', size: 10 }, Number.NaN)).toBe('duration')
  })

  it('un efecto (hasta 30 s) no pesa más de 10 MB; uno largo sí, y sin duración aún no se sabe', () => {
    expect(SOUND_INSTANT_MAX_BYTES).toBe(10 * 1024 * 1024)
    expect(soundFileProblem({ name: 'a.wav', size: SOUND_INSTANT_MAX_BYTES }, SOUND_INSTANT_MAX_MS)).toBeNull()
    expect(soundFileProblem({ name: 'a.wav', size: SOUND_INSTANT_MAX_BYTES + 1 }, SOUND_INSTANT_MAX_MS)).toBe('instantSize')
    expect(soundFileProblem({ name: 'a.wav', size: SOUND_INSTANT_MAX_BYTES + 1 }, SOUND_INSTANT_MAX_MS + 1)).toBeNull()
    expect(soundFileProblem({ name: 'a.wav', size: SOUND_INSTANT_MAX_BYTES + 1 })).toBeNull()
  })
})

describe('soundInput', () => {
  const valid = { fileId: UUID, name: ' Aplausos ', category: '  Juegos   de mesa ', durationMs: 4200 }

  it('normaliza nombre y categoría', () => {
    expect(soundInput(valid)).toEqual({ ok: true, data: { fileId: UUID, name: 'Aplausos', category: 'Juegos de mesa', durationMs: 4200 } })
  })

  it('nombre 1–60, categoría 1–40 y duración 1–7 200 000 ms (2 h)', () => {
    expect(errorsOf(soundInput({ ...valid, name: '  ', category: '' }))).toEqual({ name: REQUIRED_MESSAGE, category: REQUIRED_MESSAGE })
    expect(errorsOf(soundInput({ ...valid, name: 'a'.repeat(61), category: 'b'.repeat(41) }))).toEqual({ name: maxMessage(60), category: maxMessage(40) })
    expect(soundInput({ ...valid, name: 'a'.repeat(60), category: 'b'.repeat(40) }).ok).toBe(true)
    expect(errorsOf(soundInput({ ...valid, durationMs: 7_200_001 }))).toEqual({ durationMs: SOUNDBOARD_MESSAGES.fileDuration })
    expect(errorsOf(soundInput({ ...valid, durationMs: 0 }))).toEqual({ durationMs: SOUNDBOARD_MESSAGES.fileDuration })
    expect(errorsOf(soundInput({ ...valid, fileId: 'x' }))).toEqual({ fileId: 'Identificador no válido' })
    expect(soundInput({ ...valid, category: 42 }).ok).toBe(false)
  })
})

describe('borrado y packs', () => {
  it('soundTrashInput: 1–100 ids sin repetidos', () => {
    expect(soundTrashInput({ ids: [UUID, UUID, UUID2] })).toEqual({ ok: true, data: { ids: [UUID, UUID2] } })
    expect(soundTrashInput({ ids: [] }).ok).toBe(false)
    expect(soundTrashInput({ ids: ids(101) }).ok).toBe(false)
    expect(soundTrashInput({ ids: ids(100) }).ok).toBe(true)
    expect(soundTrashInput({}).ok).toBe(false)
  })

  it('soundPackInput: nombre 1–60 y hasta 100 sonidos (opcional)', () => {
    expect(soundPackInput({ name: ' Juegos de hoy ' })).toEqual({ ok: true, data: { name: 'Juegos de hoy', soundIds: [] } })
    expect(soundPackInput({ name: 'Pack', soundIds: [UUID, UUID] })).toEqual({ ok: true, data: { name: 'Pack', soundIds: [UUID] } })
    expect(errorsOf(soundPackInput({ name: 'a'.repeat(61) }))).toEqual({ name: maxMessage(60) })
    expect(soundPackInput({ name: 'Pack', soundIds: ids(101) }).ok).toBe(false)
    expect(soundPackInput({ name: 'Pack', soundIds: ['x'] }).ok).toBe(false)
  })

  it('soundPackRename y soundPackSoundsInput', () => {
    expect(soundPackRename({ name: ' Otro ' })).toEqual({ ok: true, data: { name: 'Otro' } })
    expect(soundPackRename({ name: '' }).ok).toBe(false)
    expect(soundPackSoundsInput({ soundIds: [UUID] })).toEqual({ ok: true, data: { soundIds: [UUID] } })
    expect(soundPackSoundsInput({ soundIds: [] }).ok).toBe(false)
  })
})

describe('formatSoundProgress', () => {
  it('con un total de una hora o más, lo transcurrido también va en h:mm:ss', () => {
    expect(formatSoundProgress(1_818_000, 3_600_000)).toEqual({ elapsed: '0:30:18', total: '1:00:00' })
    expect(formatSoundProgress(750_000, 6_300_000)).toEqual({ elapsed: '0:12:30', total: '1:45:00' })
    expect(formatSoundProgress(0, 3_599_100)).toEqual({ elapsed: '0:00:00', total: '1:00:00' })
    expect(formatSoundProgress(3_100, 5_000)).toEqual({ elapsed: '0:03', total: '0:05' })
    // Nunca pasa del total.
    expect(formatSoundProgress(9_000, 5_000)).toEqual({ elapsed: '0:05', total: '0:05' })
    expect(formatSoundTime(65_000, 'floor', true)).toBe('0:01:05')
  })
})

describe('isLongSound', () => {
  it('más de 30 s es «largo»: no suena desde la tarjeta', () => {
    expect(isLongSound(SOUND_INSTANT_MAX_MS)).toBe(false)
    expect(isLongSound(SOUND_INSTANT_MAX_MS + 1)).toBe(true)
    expect(isLongSound(SOUND_MAX_DURATION_MS)).toBe(true)
    expect(isLongSound(1)).toBe(false)
  })
})
