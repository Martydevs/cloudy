<script setup lang="ts">
// Cadena de pensamiento (port de `ChainOfThought` de prompt-kit): una lista de `ChatChainOfThoughtStep` unidos por una línea.
// La línea del último paso se oculta con CSS (`group-last`), sin que cada paso tenga que saber si es el último.
</script>

<template>
  <div>
    <slot />
  </div>
</template>
