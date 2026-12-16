<script setup lang="ts">
// Imagen generada o recibida en memoria (port de `Image` de prompt-kit): `base64` (+ `mediaType`) o `uint8Array`, como los
// `files` del AI SDK. Mientras no hay datos muestra un esqueleto con el mismo nombre accesible.
const props = withDefaults(defineProps<{
  alt: string
  base64?: string
  uint8Array?: Uint8Array
  mediaType?: string
}>(), { base64: undefined, uint8Array: undefined, mediaType: 'image/png' })

const blob = computed(() => props.uint8Array ? new Blob([props.uint8Array as BlobPart], { type: props.mediaType }) : undefined)
const objectUrl = useObjectUrl(blob)
const src = computed(() => props.base64 ? `data:${props.mediaType};base64,${props.base64}` : objectUrl.value)
</script>

<template>
  <img v-if="src" :src="src" :alt="alt" class="h-auto max-w-full overflow-hidden rounded-box">
  <div v-else role="img" :aria-label="alt" class="skeleton block aspect-square max-w-xs rounded-box" />
</template>
