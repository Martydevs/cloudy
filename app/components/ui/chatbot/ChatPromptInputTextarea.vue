<script setup lang="ts">
// Texto de `ChatPromptInput`: crece con lo escrito hasta `maxHeight` (después hace scroll). Intro envía; Mayús+Intro
// y la composición de un IME (acentos, japonés…) no.
const props = withDefaults(defineProps<{
  /** Nombre accesible (no hay `<label>` visible). */
  label?: string
  placeholder?: string
  /** Alto fijo: no crece con el texto. Se lee al montar. */
  disableAutosize?: boolean
}>(), { label: 'Mensaje para el asistente', placeholder: 'Escribe un mensaje…', disableAutosize: false })

const { value, disabled, maxHeight, textarea, submit } = injectChat(CHAT_PROMPT_INPUT, 'ChatPromptInputTextarea', 'ChatPromptInput')

if (!props.disableAutosize) useTextareaAutosize({ element: textarea, input: value })

const style = computed(() => ({
  maxHeight: typeof maxHeight.value === 'number' ? `${maxHeight.value}px` : maxHeight.value,
}))

function onEnter(event: KeyboardEvent) {
  if (event.shiftKey || event.isComposing) return
  event.preventDefault()
  submit()
}

function bind(el: Element | ComponentPublicInstance | null) {
  textarea.value = el as HTMLTextAreaElement | null
}
</script>

<template>
  <textarea
    :ref="bind"
    v-model="value"
    rows="1"
    :aria-label="label"
    :placeholder="placeholder"
    :disabled="disabled"
    :style="style"
    class="block min-h-11 w-full resize-none overflow-y-auto bg-transparent px-3 py-2.5 text-base leading-6 outline-none placeholder:text-base-content/60 disabled:cursor-not-allowed"
    @keydown.enter="onEnter"
  />
</template>
