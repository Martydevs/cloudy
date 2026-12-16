<script setup lang="ts">
// Marco de un bloque de código (port de `CodeBlock` de prompt-kit). Dentro: opcional `ChatCodeBlockGroup` (cabecera) y
// `ChatCodeBlockCode`.
</script>

<template>
  <div class="flex w-full min-w-0 flex-col overflow-clip rounded-box border border-base-300 bg-base-200">
    <slot />
  </div>
</template>
