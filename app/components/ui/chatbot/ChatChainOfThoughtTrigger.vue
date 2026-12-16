<script setup lang="ts">
// Botón de un paso de `ChatChainOfThought`. Sin `icon` lleva un punto; con `icon`, el icono se cambia por la flecha al
// pasar el puntero o enfocar.
withDefaults(defineProps<{
  icon?: string
  swapIconOnHover?: boolean
}>(), { icon: undefined, swapIconOnHover: true })

const { open, toggle, contentId } = injectChat(CHAT_COLLAPSIBLE, 'ChatChainOfThoughtTrigger', 'ChatChainOfThoughtStep')
</script>

<template>
  <button
    type="button"
    class="group flex min-h-11 items-center justify-start gap-1 text-left text-sm text-base-content/70 transition-colors hover:text-base-content"
    :aria-expanded="open"
    :aria-controls="contentId"
    @click="toggle"
  >
    <span class="flex items-center gap-2">
      <span class="relative inline-flex size-4 shrink-0 items-center justify-center" aria-hidden="true">
        <template v-if="icon">
          <Icon :name="icon" class="size-4 transition-opacity" :class="{ 'group-hover:opacity-0 group-focus-visible:opacity-0': swapIconOnHover }" />
          <Icon
            v-if="swapIconOnHover"
            name="lucide:chevron-down"
            class="absolute size-4 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
            :class="{ 'rotate-180': open }"
          />
        </template>
        <span v-else class="size-2 rounded-full bg-current" />
      </span>
      <span><slot /></span>
    </span>
    <Icon
      v-if="!icon"
      name="lucide:chevron-down"
      class="size-4 shrink-0 transition-transform motion-reduce:transition-none"
      :class="{ 'rotate-180': open }"
      aria-hidden="true"
    />
  </button>
</template>
