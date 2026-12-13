// Panel de sonidos (`/soundboard`): límites, valores permitidos y textos que usan el servidor, los validadores
// (`shared/validation/soundboard.ts`) y los formularios, así no se repiten.
import { MAX_AUDIO_FILE_SIZE } from './files'

export const SOUND_NAME_MAX = 60
export const SOUND_CATEGORY_MAX = 40
export const SOUND_PACK_NAME_MAX = 60
/** 250 MB por sonido: el tope del audio en el drive (una grabación de 2 h en MP3 cabe). */
export const SOUND_MAX_BYTES = MAX_AUDIO_FILE_SIZE
/** 2 h por sonido (lo mide el navegador; solo sirve para mostrar). */
export const SOUND_MAX_DURATION_MS = 7_200_000
/**
 * Hasta 30 s un sonido es un efecto: se decodifica entero (howler) y suena al instante desde su tarjeta. Más largo es
 * «largo»: nunca se precarga y se escucha en su página (`/soundboard/<id>`), que lo transmite sin bajarlo entero.
 */
export const SOUND_INSTANT_MAX_MS = 30_000
/**
 * 10 MB para un efecto (hasta 30 s): 30 s de WAV estéreo a 48 kHz y 24 bits pesan 8,6 MB. La duración la informa el
 * navegador; sin este tope, un audio enorme registrado como «corto» se decodificaría entero en cada equipo que abra el panel.
 */
export const SOUND_INSTANT_MAX_BYTES = 10_485_760
/** Segundos que saltan «Retroceder» y «Adelantar» en el reproductor. */
export const SOUND_PLAYER_SKIP_S = 15
/** Volumen del reproductor de sonidos largos la primera vez (0–1); es aparte del volumen global de los efectos. */
export const SOUND_PLAYER_DEFAULT_VOLUME = 1
/** Sonidos visibles del equipo: con este tope la lista viaja completa (unos 40 KB) y se filtra en el navegador. */
export const SOUND_MAX_COUNT = 300
/** Sonidos por pack. */
export const SOUND_PACK_MAX_SOUNDS = 100
/** Audios por lote en «Subir sonidos»: acota la memoria y el DOM del diálogo en un teléfono. */
export const SOUND_UPLOAD_BATCH_MAX = 20
/** Audios que suben a la vez en un lote (como la cola de subidas del drive); los registros van de uno en uno. */
export const SOUND_UPLOAD_CONCURRENCY = 3
/** Audios cuya duración se lee a la vez en el navegador (cada lectura abre un `<audio>`). */
export const SOUND_MEASURE_CONCURRENCY = 3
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
  fileSize: 'El audio pesa más de 250 MB. Recórtalo o elige otro.',
  fileDuration: 'El audio dura más de 2 horas. Recórtalo o elige otro.',
  fileInstantSize: 'Un sonido de hasta 30 segundos no puede pesar más de 10 MB. Guárdalo como MP3 o elige otro.',
  fileUnreadable: 'No pudimos leer ese audio. Prueba con otro archivo.',
  soundInvalid: 'Ese audio ya no sirve para el panel. Súbelo de nuevo.',
  soundboardFull: `El panel ya tiene ${SOUND_MAX_COUNT} sonidos. Elimina alguno antes de subir otro.`,
  soundNotFound: 'Ese sonido ya no está en el panel.',
  packNotFound: 'Ese pack ya no existe.',
  packForbidden: 'Solo quien lo creó o un administrador puede cambiar este pack.',
  packFull: `Un pack puede tener como máximo ${SOUND_PACK_MAX_SOUNDS} sonidos.`,
  soundsGone: 'Algunos sonidos ya no están en el panel. Revisa la selección e inténtalo de nuevo.',
} as const
