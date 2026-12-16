// Implementación con daisyUI de los componentes del catálogo de UI generativa (`shared/generative-ui.ts`) para
// json-render. Solo la usa `ChatGenerativeUi` (que se carga bajo demanda): así `@json-render/*` y `zod` no entran en el JS
// inicial de ninguna ruta. Cada componente es una función de render (`h`); lo que escribe el modelo llega como texto
// (nunca como HTML), con colores solo de los tokens del tema y controles de 44 px.
import { h } from 'vue'
import type { VNode } from 'vue'
import { defineRegistry, useBoundProp } from '@json-render/vue'
import type { ComponentRegistry, DefineRegistryResult } from '@json-render/vue'
import type { StateStore } from '@json-render/core'
import { flattenToPointers } from '@json-render/core/store-utils'
import { generativeUiCatalog, isInternalPath } from '#shared/generative-ui'
import { Icon } from '#components'
import ChatSystemMessage from '~/components/ui/chatbot/ChatSystemMessage.vue'

// Clases completas: Tailwind solo ve literales.
const GAPS = { sm: 'gap-2', md: 'gap-3', lg: 'gap-4' } as const
const BADGES = { neutral: 'badge-ghost', primary: 'badge-primary', info: 'badge-info', success: 'badge-success', error: 'badge-error' } as const
const BUTTONS = { primary: 'btn-primary', outline: 'btn-outline', ghost: 'btn-ghost' } as const
const TRENDS = {
  up: { icon: 'lucide:trending-up', label: 'Sube', tone: 'text-success' },
  down: { icon: 'lucide:trending-down', label: 'Baja', tone: 'text-error' },
  flat: { icon: 'lucide:minus', label: 'Sin cambio', tone: 'text-base-content/70' },
} as const
const ALERTS = {
  info: { variant: 'action', icon: undefined },
  success: { variant: 'action', icon: 'lucide:circle-check' },
  warning: { variant: 'warning', icon: undefined },
  error: { variant: 'error', icon: undefined },
} as const

let fieldId = 0
const nextFieldId = () => `chat-ui-field-${++fieldId}`

const { registry, handlers }: DefineRegistryResult = defineRegistry(generativeUiCatalog, {
  components: {
    Stack: ({ props, children }) => h('div', {
      class: ['flex min-w-0', props.direction === 'row' ? 'flex-row flex-wrap' : 'flex-col', GAPS[props.gap ?? 'md']],
    }, children),

    Card: ({ props, children }) => h('section', { class: 'card min-w-0 border border-base-300 bg-base-100' }, h('div', { class: 'card-body gap-3 p-4' }, [
      h('h3', { class: 'card-title text-base' }, props.title),
      props.description ? h('p', { class: 'text-sm text-base-content/70' }, props.description) : null,
      children,
    ])),

    Heading: ({ props }) => h('h4', { class: 'font-semibold' }, props.text),

    Text: ({ props }) => h('p', { class: ['whitespace-pre-wrap text-sm', { 'text-base-content/70': props.muted }] }, props.text),

    Metric: ({ props }): VNode => {
      const trend = props.trend ? TRENDS[props.trend] : null
      return h('div', { class: 'flex min-w-32 flex-1 flex-col gap-1 rounded-box bg-base-200 p-3' }, [
        h('span', { class: 'text-xs text-base-content/70' }, props.label),
        h('span', { class: 'flex items-center gap-2 text-2xl font-semibold tabular-nums' }, [
          String(props.value),
          trend ? h(Icon, { 'name': trend.icon, 'class': ['size-5', trend.tone], 'aria-label': trend.label, 'role': 'img' }) : null,
        ]),
        props.hint ? h('span', { class: 'text-xs text-base-content/70' }, props.hint) : null,
      ])
    },

    Badge: ({ props }) => h('span', { class: ['badge badge-soft', BADGES[props.tone ?? 'neutral']] }, props.label),

    Progress: ({ props }) => {
      const value = Math.min(100, Math.max(0, props.value))
      return h('div', { class: 'flex flex-col gap-1' }, [
        h('div', { class: 'flex justify-between text-sm' }, [h('span', props.label), h('span', { class: 'tabular-nums text-base-content/70' }, `${value} %`)]),
        h('progress', { 'class': 'progress progress-primary w-full', 'value': value, 'max': 100, 'aria-label': props.label }),
      ])
    },

    ListItem: ({ props }) => h('div', { class: 'flex flex-col rounded-field border border-base-300 px-3 py-2' }, [
      h('span', { class: 'text-sm font-medium' }, props.title),
      props.description ? h('span', { class: 'text-sm text-base-content/70' }, props.description) : null,
    ]),

    Alert: ({ props }) => {
      const look = ALERTS[props.tone ?? 'info']
      return h(ChatSystemMessage, { variant: look.variant, fill: true, icon: look.icon }, () => props.message)
    },

    Input: ({ props, bindings }) => {
      const [value, setValue] = useBoundProp(props.value ?? '', bindings?.value)
      const id = nextFieldId()
      const field: VNode = props.multiline
        ? h('textarea', {
            id,
            class: 'textarea w-full',
            value,
            placeholder: props.placeholder ?? undefined,
            onInput: (event: Event) => setValue((event.target as HTMLTextAreaElement).value),
          })
        : h('input', {
            id,
            class: 'input w-full',
            type: 'text',
            value,
            placeholder: props.placeholder ?? undefined,
            onInput: (event: Event) => setValue((event.target as HTMLInputElement).value),
          })
      return h('div', { class: 'flex flex-col gap-1' }, [h('label', { for: id, class: 'text-sm font-medium' }, props.label), field])
    },

    Checkbox: ({ props, bindings }) => {
      const [checked, setChecked] = useBoundProp(props.checked ?? false, bindings?.checked)
      return h('label', { class: 'flex min-h-11 cursor-pointer items-center gap-3 text-sm' }, [
        h('input', {
          type: 'checkbox',
          class: 'checkbox checkbox-primary',
          checked: !!checked,
          onChange: (event: Event) => setChecked((event.target as HTMLInputElement).checked),
        }),
        props.label,
      ])
    },

    Button: ({ props, emit }) => h('button', {
      type: 'button',
      class: ['btn', BUTTONS[props.variant ?? 'primary']],
      onClick: () => emit('press'),
    }, props.label),
  },
  actions: {
    // Solo páginas de Cloudy: el modelo nunca puede mandar a otro sitio.
    openPage: async (params) => {
      if (isInternalPath(params?.path)) await navigateTo(params.path)
    },
  },
})

export const generativeUiRegistry: ComponentRegistry = registry
/**
 * Manejadores de las acciones propias del catálogo para `JSONUIProvider`, conectados al almacén de esa UI (las integradas,
 * como `setState`, ya vienen). json-render no ejecuta una acción si no recibe con qué escribir el estado.
 */
export function generativeUiHandlers(store: StateStore): Record<string, (params: Record<string, unknown>) => Promise<void>> {
  return handlers(
    () => updater => store.update(flattenToPointers(updater(store.getSnapshot()))),
    () => store.getSnapshot(),
  )
}
