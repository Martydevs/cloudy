<script setup lang="ts">
// Etiquetas de categoría del panel de búsqueda (change `search-redesign`, design D3): botones de alternar con punto de
// color, icono, texto y una palomita al estar elegidas: el color nunca es la única pista. Ninguna elegida = todas;
// varias = cualquiera de ellas.
import type { SearchCategoryId } from '~/utils/search-areas'

const props = defineProps<{ categories: readonly SearchCategoryId[] }>()
const selected = defineModel<SearchCategoryId[]>({ required: true })

function toggle(id: SearchCategoryId) {
  selected.value = selected.value.includes(id)
    ? selected.value.filter(value => value !== id)
    : props.categories.filter(value => value === id || selected.value.includes(value))
}
</script>

<template>
  <!-- En teléfono se desliza sin barra visible (con el teclado abierto no sobra alto); desde `lg` pasa a varias filas para
       que todas se vean. `py-1` deja sitio al anillo de foco. -->
  <div class="-mx-3 overflow-x-auto px-3 py-1 [scrollbar-width:none] lg:overflow-visible">
    <div role="group" :aria-label="messages.search.categories" class="flex w-max gap-2 lg:w-auto lg:flex-wrap">
      <button
        v-for="id in categories"
        :key="id"
        type="button"
        class="btn rounded-full font-normal whitespace-nowrap"
        :class="selected.includes(id) ? 'btn-soft btn-primary' : 'btn-ghost border-base-300'"
        :aria-pressed="selected.includes(id)"
        :data-category="id"
        @click="toggle(id)"
      >
        <Icon v-if="selected.includes(id)" name="lucide:check" class="size-4" aria-hidden="true" />
        <span v-else class="size-2.5 rounded-full" :class="TONE_DOT[SEARCH_CATEGORIES[id].tone]" aria-hidden="true" />
        <Icon :name="SEARCH_CATEGORIES[id].icon" class="size-4 opacity-80" aria-hidden="true" />
        {{ SEARCH_CATEGORIES[id].label }}
      </button>
    </div>
  </div>
</template>
