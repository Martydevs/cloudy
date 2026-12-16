<script setup lang="ts">
// Barra para valorar una respuesta (port de `FeedbackBar` de prompt-kit): título, «Útil», «No útil» y cerrar. Ranura `icon`
// para un icono a la izquierda.
withDefaults(defineProps<{ title?: string }>(), { title: '¿Te sirvió esta respuesta?' })
const emit = defineEmits<{ helpful: [], notHelpful: [], close: [] }>()
</script>

<template>
  <div class="inline-flex max-w-full rounded-box border border-base-300 bg-base-100 text-sm">
    <div class="flex w-full items-center justify-between">
      <div class="flex min-w-0 flex-1 items-center gap-3 py-2 pl-4">
        <slot name="icon" />
        <span class="font-medium">{{ title }}</span>
      </div>
      <div class="flex items-center gap-0.5 px-2">
        <button type="button" class="btn btn-ghost btn-square" aria-label="Útil" @click="emit('helpful')">
          <Icon name="lucide:thumbs-up" class="size-4" aria-hidden="true" />
        </button>
        <button type="button" class="btn btn-ghost btn-square" aria-label="No útil" @click="emit('notHelpful')">
          <Icon name="lucide:thumbs-down" class="size-4" aria-hidden="true" />
        </button>
      </div>
      <div class="flex items-center self-stretch border-l border-base-300 px-1">
        <button type="button" class="btn btn-ghost btn-square" aria-label="Cerrar" @click="emit('close')">
          <Icon name="lucide:x" class="size-5" aria-hidden="true" />
        </button>
      </div>
    </div>
  </div>
</template>
