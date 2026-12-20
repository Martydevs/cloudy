<script setup lang="ts">
// Adjuntar archivos al mensaje (port de `FileUpload` de prompt-kit): un selector oculto que abre `ChatFileUploadTrigger` y,
// mientras se arrastran archivos sobre la ventana, la capa `ChatFileUploadContent`. Mientras está montado, soltar archivos
// en cualquier parte de la página los adjunta (en vez de abrirlos el navegador). Emite `files` con los archivos elegidos.
const props = withDefaults(defineProps<{
  multiple?: boolean
  /** Igual que el `accept` de un `<input type="file">`. */
  accept?: string
  disabled?: boolean
}>(), { multiple: true, accept: undefined, disabled: false })
const emit = defineEmits<{ files: [files: File[]] }>()

const input = useTemplateRef<HTMLInputElement>('input')
const isDragging = ref(false)
let depth = 0

function add(list: FileList | null | undefined) {
  const files = Array.from(list ?? [])
  if (!files.length || props.disabled) return
  emit('files', props.multiple ? files : files.slice(0, 1))
}

function onChange(event: Event) {
  const target = event.target as HTMLInputElement
  add(target.files)
  target.value = ''
}

function hasFiles(event: DragEvent) {
  return Array.from(event.dataTransfer?.types ?? []).includes('Files')
}

useEventListener(window, 'dragenter', (event: DragEvent) => {
  if (props.disabled || !hasFiles(event)) return
  event.preventDefault()
  depth++
  isDragging.value = true
})
useEventListener(window, 'dragleave', (event: DragEvent) => {
  if (!isDragging.value) return
  event.preventDefault()
  depth = Math.max(0, depth - 1)
  if (depth === 0) isDragging.value = false
})
useEventListener(window, 'dragover', (event: DragEvent) => {
  if (isDragging.value) event.preventDefault()
})
useEventListener(window, 'drop', (event: DragEvent) => {
  if (!isDragging.value) return
  event.preventDefault()
  depth = 0
  isDragging.value = false
  add(event.dataTransfer?.files)
})

provide(CHAT_FILE_UPLOAD, {
  isDragging,
  disabled: toRef(props, 'disabled'),
  open: () => {
    if (!props.disabled) input.value?.click()
  },
})
</script>

<template>
  <input
    ref="input"
    type="file"
    class="hidden"
    :multiple="multiple"
    :accept="accept"
    :disabled="disabled"
    tabindex="-1"
    aria-hidden="true"
    @change="onChange"
  >
  <slot />
</template>
