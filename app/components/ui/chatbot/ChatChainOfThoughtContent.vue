<script setup lang="ts">
// Detalle de un paso de `ChatChainOfThought`, con la línea que lo une al siguiente (no en el último).
</script>

<template>
  <ChatCollapsibleContent>
    <div class="grid grid-cols-[min-content_minmax(0,1fr)] gap-x-4">
      <div class="ml-[7.5px] h-full w-px bg-primary/30 group-last/cot:bg-transparent" aria-hidden="true" />
      <div class="space-y-2 pb-1">
        <slot />
      </div>
    </div>
  </ChatCollapsibleContent>
</template>
