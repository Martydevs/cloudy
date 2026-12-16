<script setup lang="ts">
// Un paso de `ChatChainOfThought`, plegable (cerrado por defecto): `ChatChainOfThoughtTrigger` + `ChatChainOfThoughtContent`.
const open = defineModel<boolean>('open', { default: false })
provideChatCollapsible(open)
</script>

<template>
  <div class="group/cot">
    <slot />
    <div class="flex justify-start group-last/cot:hidden" aria-hidden="true">
      <div class="ml-[7.5px] h-4 w-px bg-primary/30" />
    </div>
  </div>
</template>
