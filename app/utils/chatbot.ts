// Piezas compartidas de los componentes del asistente (`components/ui/chatbot/`, port a Vue + daisyUI de prompt-kit):
// las llaves de `provide`/`inject` de los componentes compuestos (entrada, desplegables, conversación, fuente) y las reglas
// puras que se prueban sin montar nada.
import type { InjectionKey, Ref } from 'vue'

/** Estado que `ChatPromptInput` comparte con su textarea y sus acciones. */
export interface ChatPromptInputContext {
  value: Ref<string>
  loading: Readonly<Ref<boolean>>
  disabled: Readonly<Ref<boolean>>
  maxHeight: Readonly<Ref<number | string>>
  textarea: Ref<HTMLTextAreaElement | null>
  submit: () => void
}
export const CHAT_PROMPT_INPUT: InjectionKey<ChatPromptInputContext> = Symbol('chat-prompt-input')

/** Un bloque que se abre y se cierra (razonamiento, pasos, cadena de pensamiento, herramienta). */
export interface ChatCollapsibleContext {
  open: Readonly<Ref<boolean>>
  toggle: () => void
  contentId: string
}
export const CHAT_COLLAPSIBLE: InjectionKey<ChatCollapsibleContext> = Symbol('chat-collapsible')

/** Lo que `ChatContainer` expone a su botón «ir al final» y a su contenido. */
export interface ChatScrollContext {
  isAtBottom: Readonly<Ref<boolean>>
  scrollToBottom: (behavior?: ScrollBehavior) => void
  /** Lleva el foco al registro (sin desplazarlo): «Ir al final» se vuelve inerte al llegar y no debe soltar el foco. */
  focusLog: () => void
  setContent: (el: HTMLElement | null) => void
}
export const CHAT_SCROLL: InjectionKey<ChatScrollContext> = Symbol('chat-scroll')

/** Lo que `ChatFileUpload` comparte con su botón y con la capa que aparece al arrastrar archivos. */
export interface ChatFileUploadContext {
  isDragging: Readonly<Ref<boolean>>
  disabled: Readonly<Ref<boolean>>
  open: () => void
}
export const CHAT_FILE_UPLOAD: InjectionKey<ChatFileUploadContext> = Symbol('chat-file-upload')

export interface ChatSourceContext { href: string, domain: string, descriptionId: string }
export const CHAT_SOURCE: InjectionKey<Readonly<Ref<ChatSourceContext>>> = Symbol('chat-source')

/** `inject` que falla con un mensaje claro si el componente se usa fuera de su raíz. */
export function injectChat<T>(key: InjectionKey<T>, component: string, root: string): T {
  const context = inject(key, null)
  if (!context) throw new Error(`${component} debe usarse dentro de <${root}>`)
  return context
}

/** Crea y comparte el estado de un desplegable a partir de un `v-model:open`. */
export function provideChatCollapsible(open: Ref<boolean>): ChatCollapsibleContext {
  const context: ChatCollapsibleContext = {
    open,
    toggle: () => { open.value = !open.value },
    contentId: useId(),
  }
  provide(CHAT_COLLAPSIBLE, context)
  return context
}

export type ChatSize = 'sm' | 'md' | 'lg'

export type ChatLoaderVariant =
  | 'circular' | 'classic' | 'pulse' | 'pulse-dot' | 'dots' | 'typing'
  | 'wave' | 'bars' | 'terminal' | 'text-blink' | 'text-shimmer' | 'loading-dots'

export const CHAT_LOADER_VARIANTS: readonly ChatLoaderVariant[] = [
  'circular', 'classic', 'pulse', 'pulse-dot', 'dots', 'typing',
  'wave', 'bars', 'terminal', 'text-blink', 'text-shimmer', 'loading-dots',
]

/** Estados de una llamada a herramienta (mismos nombres que las partes `tool-*` del AI SDK). */
export type ChatToolState = 'input-streaming' | 'input-available' | 'output-available' | 'output-error'

export interface ChatToolPart {
  type: string
  state: ChatToolState
  input?: Record<string, unknown>
  output?: Record<string, unknown>
  toolCallId?: string
  errorText?: string
}

/** Texto legible de un valor de entrada o salida de una herramienta. */
export function formatToolValue(value: unknown): string {
  if (value === null) return 'null'
  if (value === undefined) return 'undefined'
  if (typeof value === 'string') return value
  if (typeof value === 'object') return JSON.stringify(value, null, 2)
  return String(value)
}

/** Dominio que se muestra de una fuente, sin `www.`; si no es una URL, su último segmento. */
export function sourceDomain(href: string): string {
  let domain: string
  try {
    domain = new URL(href).hostname
  }
  catch {
    domain = href.split('/').pop() || href
  }
  return domain.replace(/^www\./, '')
}

/** Partes de `text` alrededor de la primera coincidencia de `query` (sin distinguir mayúsculas), o `null`. */
export function highlightParts(text: string, query: string): { before: string, match: string, after: string } | null {
  const needle = query.trim().toLowerCase()
  if (!needle) return null
  const index = text.toLowerCase().indexOf(needle)
  if (index === -1) return null
  return {
    before: text.slice(0, index),
    match: text.slice(index, index + needle.length),
    after: text.slice(index + needle.length),
  }
}

/** Lenguaje de un bloque de código de Markdown (` ```ts `); `plaintext` si no lo dice. */
export function codeLanguage(lang: string | undefined | null): string {
  const match = lang?.trim().match(/^[\w+#-]+/)
  return match ? match[0].toLowerCase() : 'plaintext'
}
