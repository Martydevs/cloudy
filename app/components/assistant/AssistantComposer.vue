<script setup lang="ts">
// Caja de mensaje del asistente (change `assistant-chat-foundation`, D7): `ChatPromptInput` con su texto y una fila de
// acciones. Intro envía, Mayús+Intro hace un salto de línea, un texto en blanco no se envía. Mientras responde, «Enviar» se
// vuelve «Detener» y un nuevo envío no se acepta. Sin adjuntos ni búsqueda en el drive (llegan en `assistant-attachments`).
// «Herramientas» (`AssistantTools`) guarda el permiso de búsqueda web del mensaje que se está escribiendo: sale con el
// envío y vuelve a apagarse.
// Alto mínimo fijo (texto de una línea + fila de acciones), así nada se mueve cuando llega «Recientes» o el contador.
import { ASSISTANT_MESSAGE_MAX } from '#shared/constants/assistant'
import type { AssistantDraft } from '~/utils/assistant-chat'

const value = defineModel<string>({ default: '' })
const webSearch = defineModel<boolean>('webSearch', { default: false })
const props = withDefaults(defineProps<{
  /** Hay una respuesta en curso: el botón es «Detener». */
  busy?: boolean
  /** Hay clave de Exa: sin ella «Buscar en la web» se muestra desactivada, con el motivo. */
  webSearchAvailable?: boolean
  /** El asistente no está disponible: la caja no se usa (el motivo lo muestra quien la usa). */
  disabled?: boolean
  /**
   * Se puede escribir pero no enviar, y no hay nada que detener: el primer envío se está preparando, o la respuesta en
   * curso la transmite otra pestaña.
   */
  locked?: boolean
}>(), { busy: false, webSearchAvailable: false, disabled: false, locked: false })
const emit = defineEmits<{ submit: [draft: AssistantDraft], stop: [] }>()

/** El contador aparece al acercarse al límite (90 %), para no distraer en mensajes normales. */
const COUNTER_FROM = Math.floor(ASSISTANT_MESSAGE_MAX * 0.9)

const counterId = useId()
const length = computed(() => value.value.length)
const tooLong = computed(() => length.value > ASSISTANT_MESSAGE_MAX)
const blank = computed(() => value.value.trim() === '')
const canSend = computed(() => !props.disabled && !props.busy && !props.locked && !blank.value && !tooLong.value)

const root = useTemplateRef<HTMLElement>('root')

function submit() {
  if (!canSend.value) return
  const draft: AssistantDraft = { text: value.value.trim(), webSearch: webSearch.value && props.webSearchAvailable }
  // El permiso vale para un solo mensaje: el siguiente empieza sin búsqueda.
  value.value = ''
  webSearch.value = false
  emit('submit', draft)
}

/** Lleva el foco al texto (tras elegir una sugerencia, o al abrir un chat). */
function focus() {
  root.value?.querySelector('textarea')?.focus()
}

// «Detener» desaparece al terminar la respuesta: si tenía el foco, vuelve al texto en vez de caer al `<body>`.
const stopButton = useTemplateRef<HTMLButtonElement>('stopButton')
watch(() => props.busy, (now, before) => {
  if (before && !now && stopButton.value && document.activeElement === stopButton.value) void nextTick(focus)
}, { flush: 'pre' })

function stop() {
  emit('stop')
  focus()
}

defineExpose({ focus })
</script>

<template>
  <div ref="root" class="w-full">
    <ChatPromptInput v-model="value" :loading="busy" :disabled="disabled" class="min-h-[6.5rem]" @submit="submit">
      <ChatPromptInputTextarea
        :label="messages.assistant.promptLabel"
        :placeholder="disabled ? messages.assistant.unavailablePlaceholder : messages.assistant.promptPlaceholder"
        :aria-describedby="length >= COUNTER_FROM ? counterId : undefined"
        :aria-invalid="tooLong || undefined"
      />
      <ChatPromptInputActions class="justify-between pt-1">
        <AssistantTools v-model="webSearch" :available="webSearchAvailable" :disabled="disabled" />
        <!-- El contador vive en la misma fila que el botón: aparecer no cambia el alto de la caja. -->
        <span
          :id="counterId"
          class="min-w-0 px-2 text-xs tabular-nums"
          :class="tooLong ? 'text-error' : 'text-base-content/70'"
        >
          <template v-if="tooLong">{{ messages.assistant.tooLong }}</template>
          <template v-else-if="length >= COUNTER_FROM">{{ messages.assistant.counter(length) }}</template>
        </span>
        <ChatAction :tooltip="busy ? messages.assistant.stop : messages.assistant.send" class="shrink-0">
          <button
            v-if="busy"
            ref="stopButton"
            type="button"
            class="btn btn-primary btn-circle"
            :aria-label="messages.assistant.stop"
            @click="stop"
          >
            <Icon name="lucide:square" class="size-4 fill-current" aria-hidden="true" />
          </button>
          <button
            v-else
            type="button"
            class="btn btn-primary btn-circle"
            :aria-label="messages.assistant.send"
            :disabled="!canSend"
            @click="submit"
          >
            <Icon name="lucide:arrow-up" class="size-5" aria-hidden="true" />
          </button>
        </ChatAction>
      </ChatPromptInputActions>
    </ChatPromptInput>
  </div>
</template>
