<script setup lang="ts">
// Fuente citada en una respuesta (port de `Source` de prompt-kit): `ChatSourceTrigger` (la píldora enlazada) y
// `ChatSourceContent` (la tarjeta con título y descripción). La tarjeta se abre al pasar el puntero o al enfocar el enlace
// (`dropdown` de daisyUI), y su texto queda como descripción accesible del enlace.
const props = defineProps<{ href: string }>()

const descriptionId = useId()
provide(CHAT_SOURCE, computed(() => ({ href: props.href, domain: sourceDomain(props.href), descriptionId })))
</script>

<template>
  <span class="group/source dropdown dropdown-hover dropdown-top dropdown-center inline-block align-middle">
    <slot />
  </span>
</template>
