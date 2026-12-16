<script setup lang="ts">
// Pasos de `ChatSteps`, con una barra vertical a la izquierda (ranura `bar` para cambiarla).
</script>

<template>
  <ChatCollapsibleContent>
    <div class="mt-1 grid min-w-0 max-w-full grid-cols-[min-content_minmax(0,1fr)] items-start gap-x-3">
      <div class="min-w-0 self-stretch">
        <slot name="bar">
          <ChatStepsBar />
        </slot>
      </div>
      <div class="min-w-0 space-y-2">
        <slot />
      </div>
    </div>
  </ChatCollapsibleContent>
</template>
