<script setup lang="ts">
withDefaults(defineProps<{
  title: string
  description?: string
  wideSpacing?: boolean
}>(), { wideSpacing: false })

defineSlots<{
  title?: () => unknown
  description?: () => unknown
  actions?: () => unknown
  default?: () => unknown
}>()
</script>

<template>
  <div class="flex flex-col" :class="wideSpacing ? 'gap-6' : 'gap-4'">
    <header v-if="$slots.actions" class="flex flex-wrap items-center justify-between gap-3">
      <div class="flex flex-col gap-1">
        <h1 class="text-2xl font-semibold"><slot name="title">{{ title }}</slot></h1>
        <p v-if="description || $slots.description" class="text-base-content/70"><slot name="description">{{ description }}</slot></p>
      </div>
      <slot name="actions" />
    </header>
    <header v-else class="flex flex-col gap-1">
      <h1 class="text-2xl font-semibold"><slot name="title">{{ title }}</slot></h1>
      <p v-if="description || $slots.description" class="text-base-content/70"><slot name="description">{{ description }}</slot></p>
    </header>
    <slot />
  </div>
</template>
