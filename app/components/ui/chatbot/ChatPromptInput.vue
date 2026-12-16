<script setup lang="ts">
// Caja de mensaje del asistente (port de `PromptInput` de prompt-kit). Componente compuesto: dentro van
// `ChatPromptInputTextarea` y `ChatPromptInputActions` (con `ChatAction` para cada botón con tooltip). Un clic en cualquier
// parte vacía de la caja enfoca el texto; Intro envía (`submit`) y Mayús+Intro hace un salto de línea.
const value = defineModel<string>({ default: '' })
const props = withDefaults(defineProps<{
  /** La respuesta está en curso: las acciones lo leen (p. ej. «Enviar» se vuelve «Detener»). */
  loading?: boolean
  disabled?: boolean
  /** Alto máximo del texto antes de que haga scroll (px o cualquier longitud CSS). */
  maxHeight?: number | string
}>(), { loading: false, disabled: false, maxHeight: 240 })
const emit = defineEmits<{ submit: [] }>()

const textarea = ref<HTMLTextAreaElement | null>(null)

provide(CHAT_PROMPT_INPUT, {
  value,
  loading: toRef(props, 'loading'),
  disabled: toRef(props, 'disabled'),
  maxHeight: toRef(props, 'maxHeight'),
  textarea,
  submit: () => {
    if (!props.disabled) emit('submit')
  },
})

function focusText() {
  if (!props.disabled) textarea.value?.focus()
}
// Plantilla: El clic solo es un atajo de puntero: con teclado el texto ya es lo primero que se enfoca.
</script>

<template>
  <div
    class="cursor-text rounded-3xl border border-[color-mix(in_oklab,var(--color-base-content)_var(--field-border-mix,40%),transparent)] bg-base-100 p-2 shadow-sm transition-colors has-[textarea:focus-visible]:border-primary has-[textarea:focus-visible]:ring-1 has-[textarea:focus-visible]:ring-primary motion-reduce:transition-none"
    :class="{ 'cursor-not-allowed opacity-60': disabled }"
    :data-loading="loading || undefined"
    @click="focusText"
  >
    <slot />
  </div>
</template>
