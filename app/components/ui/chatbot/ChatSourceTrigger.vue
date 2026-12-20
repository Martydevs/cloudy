<script setup lang="ts">
// Píldora enlazada de `ChatSource`. `label` (p. ej. el número de la cita) reemplaza al dominio. `showFavicon` pide el icono
// del sitio al servicio de favicons de Google: es una petición a un tercero con el dominio, por eso está apagado por defecto.
const props = withDefaults(defineProps<{
  label?: string | number
  showFavicon?: boolean
}>(), { label: undefined, showFavicon: false })

const source = injectChat(CHAT_SOURCE, 'ChatSourceTrigger', 'ChatSource')
const shown = computed(() => props.label === undefined ? source.value.domain : String(props.label))
const name = computed(() => shown.value === source.value.domain
  ? `Fuente: ${source.value.domain} (se abre en otra pestaña)`
  : `Fuente ${shown.value}: ${source.value.domain} (se abre en otra pestaña)`)
const favicon = computed(() => `https://www.google.com/s2/favicons?sz=64&domain_url=${encodeURIComponent(source.value.href)}`)
</script>

<template>
  <a
    :href="source.href"
    target="_blank"
    rel="noopener noreferrer"
    :aria-label="name"
    :aria-describedby="source.descriptionId"
    class="inline-flex h-5 max-w-32 items-center gap-1 overflow-hidden rounded-full bg-base-200 py-0 text-xs text-base-content/80 no-underline transition-colors hover:bg-base-300 hover:text-base-content"
    :class="showFavicon ? 'pl-1 pr-2' : 'px-1.5'"
  >
    <img v-if="showFavicon" :src="favicon" alt="" width="14" height="14" class="size-3.5 rounded-full" loading="lazy">
    <span class="truncate text-center tabular-nums">{{ shown }}</span>
  </a>
</template>
