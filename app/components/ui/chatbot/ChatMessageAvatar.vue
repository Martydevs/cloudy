<script setup lang="ts">
// Avatar de un mensaje. Si la imagen no carga (o no hay), muestra `fallback` (p. ej. iniciales) con el mismo nombre accesible.
const props = defineProps<{
  src?: string
  alt: string
  fallback?: string
}>()

const failed = ref(false)
watch(() => props.src, () => { failed.value = false })
// Plantilla: `self-start`: daisyUI centra `.avatar` en su fila; aquí va junto a la primera línea del mensaje.
</script>

<template>
  <div class="avatar shrink-0 self-start" :class="{ 'avatar-placeholder': !src || failed }">
    <div class="size-8 rounded-full bg-neutral text-neutral-content">
      <img v-if="src && !failed" :src="src" :alt="alt" decoding="async" @error="failed = true">
      <span v-else class="text-xs font-medium" role="img" :aria-label="alt">{{ fallback }}</span>
    </div>
  </div>
</template>
