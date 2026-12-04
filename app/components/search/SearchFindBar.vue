<script setup lang="ts">
// Buscar en la página (change `search-redesign`, design D7): «n de m coincidencias» con anterior y siguiente. La búsqueda
// y el resaltado viven en `useFindInPage`; aquí solo se muestran.
const props = defineProps<{ text: string, total: number, current: number }>()
const emit = defineEmits<{ previous: [], next: [] }>()

const m = messages.search
const label = computed(() => (props.total > 0 ? m.find.count(props.current + 1, props.total) : m.find.none))
</script>

<template>
  <div class="flex flex-col gap-2 p-3">
    <p v-if="!text.trim()" class="flex items-center gap-2 py-4 text-base-content/70">
      <Icon name="lucide:text-search" class="size-5 shrink-0" aria-hidden="true" />
      {{ m.prompt('esta página') }}
    </p>
    <template v-else>
      <div class="flex items-center gap-2">
        <p class="flex-1 font-medium" data-find-count>{{ label }}</p>
        <button type="button" class="btn btn-square" :aria-label="m.find.previous" :disabled="total === 0" @click="emit('previous')">
          <Icon name="lucide:chevron-up" class="size-5" aria-hidden="true" />
        </button>
        <button type="button" class="btn btn-square" :aria-label="m.find.next" :disabled="total === 0" @click="emit('next')">
          <Icon name="lucide:chevron-down" class="size-5" aria-hidden="true" />
        </button>
      </div>
      <p class="hidden text-sm text-base-content/70 lg:block">{{ m.find.help }}</p>
    </template>
  </div>
</template>
