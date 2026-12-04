<script setup lang="ts">
// Aviso «Filtrando por «texto»» con «Quitar filtro» en las páginas filtradas desde el panel de búsqueda que no tienen un
// buscador propio (change `search-redesign`, design D5). Peticiones muestra el texto en su barra de filtros.
const route = useRoute()
const pageSearch = usePageSearch()
const area = computed(() => searchAreaFor(route.path))
const visible = computed(() => area.value.syncsPage && !area.value.pageControl && !!pageSearch.text.value
  && !(area.value.id === 'archivos' && typeof route.query.q === 'string' && route.query.q.trim()))
</script>

<template>
  <div v-if="visible" role="status" class="alert alert-info alert-soft mb-4" data-page-search-notice>
    <Icon name="lucide:filter" class="size-5 shrink-0" aria-hidden="true" />
    <span class="min-w-0 flex-1 break-words">{{ messages.search.filtering(pageSearch.text.value) }}</span>
    <button type="button" class="btn" @click="pageSearch.clear()">
      <Icon name="lucide:x" class="size-4" aria-hidden="true" />
      {{ messages.search.clearFilter }}
    </button>
  </div>
</template>
