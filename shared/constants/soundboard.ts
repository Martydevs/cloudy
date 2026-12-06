// Panel de sonidos (`/soundboard`): límites, valores permitidos y textos que usan el servidor, los validadores
// (`shared/validation/soundboard.ts`) y los formularios, así no se repiten.

export const SOUND_NAME_MAX = 60
export const SOUND_CATEGORY_MAX = 40
export const SOUND_PACK_NAME_MAX = 60
/** 5 MB por sonido: un efecto, no una canción. */
export const SOUND_MAX_BYTES = 5_242_880
/** 30 s por sonido (lo mide el navegador; solo sirve para mostrar). */
export const SOUND_MAX_DURATION_MS = 30_000
/** Sonidos visibles del equipo: con este tope la lista viaja completa (unos 40 KB) y se filtra en el navegador. */
export const SOUND_MAX_COUNT = 300
/** Sonidos por pack. */
export const SOUND_PACK_MAX_SOUNDS = 100
/** Sonidos por petición de borrado. */
export const SOUND_TRASH_MAX = 100
/**
 * Audio que se precarga y decodifica al abrir la página (favoritos, luego el pack abierto, luego lo que se ve). Unos
 * 10 MB por cada 30 s en estéreo: el tope cuida la memoria de los teléfonos.
 */
export const SOUND_PRELOAD_BUDGET_MS = 180_000
/** Volumen global la primera vez (0–1). */
export const SOUND_DEFAULT_VOLUME = 0.7
/** Barras de la forma de onda decorativa de una tarjeta. */
export const SOUND_WAVEFORM_BARS = 24

/** Formatos de audio que acepta el panel (los de audio del drive). */
export const SOUND_EXTENSIONS = ['mp3', 'wav', 'm4a', 'aac', 'ogg'] as const
export type SoundExtension = (typeof SOUND_EXTENSIONS)[number]
/** Para el atributo `accept` del selector de archivo. */
export const SOUND_ACCEPT = SOUND_EXTENSIONS.map(ext => `.${ext}`).join(',')

/** Clave y nombre de la carpeta del drive donde vive el audio. */
export const SOUNDBOARD_FOLDER_KEY = 'soundboard'
export const SOUNDBOARD_FOLDER_NAME = 'Soundboard'

/**
 * Tonos de daisyUI para el ícono de una categoría. Nunca `warning` ni `error`: en el tema claro `warning` no contrasta y
 * `error` diría algo que no es.
 */
export const SOUND_CATEGORY_TONES = ['primary', 'secondary', 'accent', 'info', 'success'] as const
export type SoundCategoryTone = (typeof SOUND_CATEGORY_TONES)[number]

export const SOUND_ERROR_CODES = ['sound_invalid', 'soundboard_full'] as const
export type SoundErrorCode = (typeof SOUND_ERROR_CODES)[number]

export const SOUNDBOARD_MESSAGES = {
  fileType: 'Elige un audio MP3, WAV, M4A, AAC u OGG.',
  fileSize: 'El audio pesa más de 5 MB. Recórtalo o elige otro.',
  fileDuration: 'El audio dura más de 30 segundos. Recórtalo o elige otro.',
  fileUnreadable: 'No pudimos leer ese audio. Prueba con otro archivo.',
  soundInvalid: 'Ese audio ya no sirve para el panel. Súbelo de nuevo.',
  soundboardFull: `El panel ya tiene ${SOUND_MAX_COUNT} sonidos. Elimina alguno antes de subir otro.`,
  soundNotFound: 'Ese sonido ya no está en el panel.',
  packNotFound: 'Ese pack ya no existe.',
  packForbidden: 'Solo quien lo creó o un administrador puede cambiar este pack.',
  packFull: `Un pack puede tener como máximo ${SOUND_PACK_MAX_SOUNDS} sonidos.`,
  soundsGone: 'Algunos sonidos ya no están en el panel. Revisa la selección e inténtalo de nuevo.',
} as const
