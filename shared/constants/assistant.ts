// Asistente (`/asistente`, change `assistant-chat-foundation`): límites y textos que comparten el servidor, los validadores
// (`shared/validation/assistant.ts`) y la interfaz, así no se repiten.

/** Caracteres por mensaje de la persona. */
export const ASSISTANT_MESSAGE_MAX = 4000
/** Mensajes por chat (de la persona y del asistente). Cada envío suma dos: se rechaza el que dejaría más de 200. */
export const ASSISTANT_THREAD_MAX_MESSAGES = 200
/** Caracteres del título de un chat (su primer mensaje, acortado). */
export const ASSISTANT_TITLE_MAX = 60
/** Mensajes por persona y hora: cada llamada al modelo cuesta crédito (los reintentos cuentan). */
export const ASSISTANT_RATE_LIMIT = { limit: 60, windowSec: 3600 } as const
/** Días sin mensajes tras los que la limpieza diaria borra un chat. */
export const ASSISTANT_RETENTION_DAYS = 30
/** Chats por página de «Recientes». */
export const ASSISTANT_THREADS_PAGE = 30
/** Segundos tras los que un turno de respuesta abandonado (la función murió a medias) deja de bloquear el chat. */
export const ASSISTANT_REPLY_SLOT_SECONDS = 130
/** Consultas a Cloudy por respuesta; el paso siguiente debe contestar con lo que tiene. */
export const ASSISTANT_MAX_LOOKUPS = 5
/** Respuestas recientes del asistente cuyos resultados de herramientas se envían completos al modelo. */
export const ASSISTANT_HISTORY_KEEP_TOOL_TURNS = 2
/** Presupuesto máximo aproximado (en caracteres JSON) del historial enviado al modelo por turno. */
export const ASSISTANT_MODEL_HISTORY_MAX_CHARS = 120_000
/** Nombre de la herramienta de búsqueda web (Exa): la única cuyo resultado trae fuentes externas en vez de `pagina`. */
export const ASSISTANT_WEB_SEARCH_TOOL = 'buscarEnWeb'

export type AssistantRatingValue = 'up' | 'down'
export const ASSISTANT_RATINGS = ['up', 'down'] as const satisfies readonly AssistantRatingValue[]

/** Códigos de error del asistente que el navegador traduce a un aviso. */
export type AssistantErrorCode =
  | 'thread_not_found'
  | 'message_not_found'
  | 'reply_in_progress'
  | 'chat_full'
  | 'message_conflict'
  | 'not_configured'
  | 'reply_failed'

/** Textos del servidor (defensa en profundidad para quien llame a la API directamente; la UI usa `app/utils/messages.ts`). */
export const ASSISTANT_MESSAGES = {
  threadNotFound: 'Este chat ya no está.',
  messageNotFound: 'Esta respuesta ya no está.',
  replyInProgress: 'El asistente todavía está respondiendo en este chat. Espera a que termine o detén la respuesta.',
  chatFull: `Este chat llegó a ${ASSISTANT_THREAD_MAX_MESSAGES} mensajes. Empieza un «Nuevo chat» para seguir.`,
  messageConflict: 'No se pudo enviar este mensaje. Recarga la página e inténtalo de nuevo.',
  notConfigured: 'El asistente no está disponible. Avisa a un administrador.',
  webNotConfigured: 'La búsqueda web no está configurada. Pide ayuda a un administrador.',
  webFailed: 'No se pudo consultar la web. Avisa del fallo y no atribuyas información a la búsqueda.',
  replyFailed: 'El asistente no pudo responder. Inténtalo de nuevo.',
  /** Se muestra en la fila de una consulta que el AI SDK rechazó (herramienta desconocida o datos de entrada no válidos). */
  lookupRejected: 'Esa consulta no está disponible.',
  /** Lo lee el modelo cuando pide una consulta de más: debe contestar con lo que ya tiene. */
  lookupLimit: `Límite de ${ASSISTANT_MAX_LOOKUPS} consultas por respuesta alcanzado. Responde con lo que ya tienes y avisa de que puede faltar información.`,
} as const
