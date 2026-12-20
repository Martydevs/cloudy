<script setup lang="ts">
// Botón de `ChatSteps`. Con `icon`, el icono va a la izquierda y se cambia por la flecha al pasar el puntero o enfocar.
withDefaults(defineProps<{
  /** Icono lucide (`lucide:search`…). */
  icon?: string
  swapIconOnHover?: boolean
}>(), { icon: undefined, swapIconOnHover: true })

const { open, toggle, contentId } = injectChat(CHAT_COLLAPSIBLE, 'ChatStepsTrigger', 'ChatSteps')
</script>

<template>
  <button
    type="button"
    class="group flex min-h-11 w-full items-center justify-start gap-1 text-left text-sm text-base-content/70 transition-colors hover:text-base-content"
    :aria-expanded="open"
    :aria-controls="contentId"
    @click="toggle"
  >
    <span class="flex items-center gap-2">
      <span v-if="icon" class="relative inline-flex size-4 items-center justify-center" aria-hidden="true">
        <Icon :name="icon" class="size-4 transition-opacity" :class="{ 'group-hover:opacity-0 group-focus-visible:opacity-0': swapIconOnHover }" />
        <Icon
          v-if="swapIconOnHover"
          name="lucide:chevron-down"
          class="absolute size-4 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
          :class="{ 'rotate-180': open }"
        />
      </span>
      <span><slot /></span>
    </span>
    <Icon
      v-if="!icon"
      name="lucide:chevron-down"
      class="size-4 transition-transform motion-reduce:transition-none"
      :class="{ 'rotate-180': open }"
      aria-hidden="true"
    />
  </button>
</template>
