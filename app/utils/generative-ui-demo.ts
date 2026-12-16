// Transporte simulado del AI SDK para el catálogo `/asistente`: responde en el navegador, sin servidor ni modelo, con
// el mismo formato que dará el asistente real en modo «inline» de json-render (texto + parches JSONL dentro de un bloque
// ```spec). Pasa por `pipeJsonRender`, igual que hará el endpoint real, así que `Chat` de `@ai-sdk/vue` y
// `useJsonRenderMessage` reciben exactamente las partes de producción (`text` + `data-spec`).
// Para el asistente real se reemplaza por `DefaultChatTransport` apuntando al endpoint; nada más cambia en la página.
import { pipeJsonRender } from '@json-render/core'
import type { ChatTransport, UIMessage, UIMessageChunk } from 'ai'

export interface DemoUiScenario {
  /** Palabras (sin acentos, en minúsculas) que eligen este escenario. */
  keywords: string[]
  /** Respuesta completa del «modelo»: texto y, si dibuja UI, un bloque ```spec con un parche JSON por línea. */
  reply: string
}

const patch = (path: string, value: unknown) => JSON.stringify({ op: 'add', path, value })
const el = (type: string, props: Record<string, unknown>, children: string[] = [], extra: Record<string, unknown> = {}) =>
  ({ type, props, children, ...extra })
const spec = (lines: string[]) => ['```spec', ...lines, '```'].join('\n')

export const DEMO_UI_SCENARIOS: DemoUiScenario[] = [
  {
    keywords: ['resumen', 'semana', 'tablero'],
    reply: [
      'Este es el resumen de la semana del equipo:',
      '',
      spec([
        patch('/root', 'resumen'),
        patch('/elements/resumen', el('Card', { title: 'Semana del 14 al 20 de diciembre', description: 'Actividad del equipo de producción' }, ['metricas', 'avance', 'pendientes', 'ir'])),
        patch('/elements/metricas', el('Stack', { direction: 'row', gap: 'md' }, ['m1', 'm2', 'm3'])),
        patch('/elements/m1', el('Metric', { label: 'Peticiones aprobadas', value: 18, hint: '+5 que la semana pasada', trend: 'up' })),
        patch('/elements/m2', el('Metric', { label: 'Presentaciones', value: 7, hint: 'Canciones con .pptx', trend: 'flat' })),
        patch('/elements/m3', el('Metric', { label: 'Archivos subidos', value: 42, hint: '3 en la papelera', trend: 'down' })),
        patch('/elements/avance', el('Progress', { label: 'Turnos finalizados del domingo', value: 60 })),
        patch('/elements/pendientes', el('Stack', { direction: 'column', gap: 'sm' }, ['pendiente'], { repeat: { statePath: '/pendientes', key: 'id' } })),
        patch('/elements/pendiente', el('ListItem', { title: { $item: 'titulo' }, description: { $item: 'detalle' } })),
        patch('/state/pendientes', []),
        patch('/state/pendientes/0', { id: '1', titulo: 'Confirmar quién opera las luces', detalle: 'Domingo, 08:00' }),
        patch('/state/pendientes/1', { id: '2', titulo: 'Revisar el pack de sonidos «Niños»', detalle: 'Actividad del sábado' }),
        patch('/elements/ir', el('Button', { label: 'Abrir el calendario', variant: 'outline' }, [], { on: { press: { action: 'openPage', params: { path: '/calendario' } } } })),
      ]),
    ].join('\n'),
  },
  {
    keywords: ['formulario', 'peticion', 'oracion'],
    reply: [
      'Te preparé un formulario para registrar una petición:',
      '',
      spec([
        patch('/root', 'form'),
        patch('/elements/form', el('Card', { title: 'Nueva petición de oración', description: null }, ['nombre', 'texto', 'anonima', 'enviar', 'ok'])),
        patch('/elements/nombre', el('Input', { label: 'Nombre', value: { $bindState: '/form/nombre' }, placeholder: 'Quién la envía', multiline: null })),
        patch('/elements/texto', el('Input', { label: 'Petición', value: { $bindState: '/form/texto' }, placeholder: 'Escribe la petición', multiline: true })),
        patch('/elements/anonima', el('Checkbox', { label: 'Mostrarla sin nombre', checked: { $bindState: '/form/anonima' } })),
        patch('/elements/enviar', el('Button', { label: 'Guardar', variant: 'primary' }, [], { on: { press: { action: 'setState', params: { statePath: '/enviada', value: true } } } })),
        patch('/elements/ok', el('Alert', { message: { $template: 'Listo: guardé la petición de ${/form/nombre}.' }, tone: 'success' }, [], { visible: { $state: '/enviada' } })),
        patch('/state/form', { nombre: '', texto: '', anonima: false }),
      ]),
    ].join('\n'),
  },
]

export const DEMO_UI_FALLBACK = 'Puedo dibujar un resumen de la semana o un formulario de petición. Pídeme uno de los dos.'

const normalize = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()

/** Respuesta simulada para el último mensaje de la persona. */
export function demoUiReply(prompt: string): string {
  const words = normalize(prompt)
  return DEMO_UI_SCENARIOS.find(s => s.keywords.some(k => words.includes(k)))?.reply ?? DEMO_UI_FALLBACK
}

/** Trozos como los manda un modelo: el texto por palabras, el bloque de UI línea a línea. */
export function demoUiDeltas(reply: string): string[] {
  return reply.split(/(?<=\n)/).flatMap(line => line.startsWith('{') || line.startsWith('```') ? [line] : line.split(/(?<= )/))
}

const textOf = (message: UIMessage | undefined) =>
  message?.parts.map(part => part.type === 'text' ? part.text : '').join('') ?? ''

/** Transporte para `new Chat({ transport })` que responde con `demoUiReply`, un trozo cada `delayMs`. */
export function createDemoUiTransport(delayMs = 40): ChatTransport<UIMessage> {
  return {
    async sendMessages({ messages, abortSignal }) {
      const prompt = textOf(messages.findLast(m => m.role === 'user'))
      const chunks: UIMessageChunk[] = [
        { type: 'start' },
        { type: 'start-step' },
        { type: 'text-start', id: 'respuesta' },
        ...demoUiDeltas(demoUiReply(prompt)).map(delta => ({ type: 'text-delta' as const, id: 'respuesta', delta })),
        { type: 'text-end', id: 'respuesta' },
        { type: 'finish-step' },
        { type: 'finish' },
      ]
      let timer: ReturnType<typeof setTimeout> | undefined
      const stream = new ReadableStream<UIMessageChunk>({
        start(controller) {
          let index = 0
          const abort = () => {
            clearTimeout(timer)
            controller.error(new DOMException('Detenido', 'AbortError'))
          }
          if (abortSignal?.aborted) return abort()
          abortSignal?.addEventListener('abort', abort, { once: true })
          const next = () => {
            if (index >= chunks.length) {
              abortSignal?.removeEventListener('abort', abort)
              controller.close()
              return
            }
            controller.enqueue(chunks[index++]!)
            timer = setTimeout(next, delayMs)
          }
          next()
        },
        cancel() {
          clearTimeout(timer)
        },
      })
      return pipeJsonRender(stream)
    },
    async reconnectToStream() {
      return null
    },
  }
}
