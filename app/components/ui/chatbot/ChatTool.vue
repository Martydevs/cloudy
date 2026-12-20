<script setup lang="ts">
// Llamada a una herramienta del modelo (port de `Tool` de prompt-kit): nombre, estado, entrada, salida, error e id, en un
// desplegable. Recibe la parte `tool-*` del AI SDK tal cual (`ChatToolPart`). Colores solo de los tokens del tema.
import type { ChatToolPart, ChatToolState } from '~/utils/chatbot'

const props = withDefaults(defineProps<{
  toolPart: ChatToolPart
  defaultOpen?: boolean
}>(), { defaultOpen: false })

const open = ref(props.defaultOpen)
const { contentId } = provideChatCollapsible(open)

// Clases completas: Tailwind solo ve literales. `warning` no se usa como color de texto (contraste en el tema claro).
const STATES: Record<ChatToolState, { icon: string, tone: string, badge: string, label: string }> = {
  'input-streaming': { icon: 'lucide:loader-circle', tone: 'text-info animate-spin motion-reduce:animate-none', badge: 'badge-info', label: 'Procesando' },
  'input-available': { icon: 'lucide:settings', tone: 'text-secondary', badge: 'badge-secondary', label: 'Lista' },
  'output-available': { icon: 'lucide:circle-check', tone: 'text-success', badge: 'badge-success', label: 'Completada' },
  'output-error': { icon: 'lucide:circle-x', tone: 'text-error', badge: 'badge-error', label: 'Error' },
}
const state = computed(() => STATES[props.toolPart.state])
const inputEntries = computed(() => Object.entries(props.toolPart.input ?? {}))
</script>

<template>
  <div class="overflow-hidden rounded-box border border-base-300 bg-base-100">
    <!-- El foco va por dentro: el botón llena la caja y `overflow-hidden` recortaría un contorno exterior. -->
    <button
      type="button"
      class="flex min-h-11 w-full items-center justify-between gap-2 rounded-box px-3 py-2 text-left transition-colors hover:bg-base-200 focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-primary"
      :aria-expanded="open"
      :aria-controls="contentId"
      @click="open = !open"
    >
      <span class="flex min-w-0 items-center gap-2">
        <Icon :name="state.icon" class="size-4 shrink-0" :class="state.tone" aria-hidden="true" />
        <!-- Ranura `title`: un nombre legible en lugar del tipo técnico (el asistente de Cloudy pone el de su consulta). -->
        <slot name="title">
          <span class="truncate font-mono text-sm font-medium">{{ toolPart.type }}</span>
        </slot>
        <span class="badge badge-soft badge-sm shrink-0" :class="state.badge">{{ state.label }}</span>
      </span>
      <Icon
        name="lucide:chevron-down"
        class="size-4 shrink-0 transition-transform motion-reduce:transition-none"
        :class="{ 'rotate-180': open }"
        aria-hidden="true"
      />
    </button>
    <ChatCollapsibleContent>
      <div class="space-y-3 border-t border-base-300 p-3">
        <div v-if="inputEntries.length">
          <h4 class="mb-2 text-sm font-medium text-base-content/70">Entrada</h4>
          <dl class="space-y-1 rounded-field border border-base-300 p-2 font-mono text-sm">
            <div v-for="[key, value] in inputEntries" :key="key" class="break-words">
              <dt class="inline text-base-content/70">{{ key }}:</dt> <dd class="inline whitespace-pre-wrap">{{ formatToolValue(value) }}</dd>
            </div>
          </dl>
        </div>
        <div v-if="toolPart.output">
          <h4 class="mb-2 text-sm font-medium text-base-content/70">Salida</h4>
          <pre
            class="max-h-60 overflow-auto whitespace-pre-wrap break-words rounded-field border border-base-300 p-2 font-mono text-sm"
            tabindex="0"
            aria-label="Salida de la herramienta"
          >{{ formatToolValue(toolPart.output) }}</pre>
        </div>
        <div v-if="toolPart.state === 'output-error' && toolPart.errorText">
          <h4 class="mb-2 text-sm font-medium text-error">Error</h4>
          <p class="rounded-field border border-error/60 bg-error/10 p-2 text-sm">{{ toolPart.errorText }}</p>
        </div>
        <p v-if="toolPart.state === 'input-streaming'" class="text-sm text-base-content/70">Procesando la llamada…</p>
        <p v-if="toolPart.toolCallId" class="border-t border-base-300 pt-2 font-mono text-xs text-base-content/70">
          ID de llamada: {{ toolPart.toolCallId }}
        </p>
      </div>
    </ChatCollapsibleContent>
  </div>
</template>
