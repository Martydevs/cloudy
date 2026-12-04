<script setup lang="ts">
// Lista vacía porque nada coincide con el filtro de texto de la página (`?buscar=`, change `search-redesign`): dice qué se
// buscó y ofrece quitar el filtro.
defineProps<{ text: string }>()
const pageSearch = usePageSearch()
</script>

<template>
  <EmptyState icon="lucide:search-x" :title="messages.search.filteredEmpty(text)" :description="messages.search.filteredEmptyHelp">
    <button type="button" class="btn" @click="pageSearch.clear()">{{ messages.search.clearFilter }}</button>
  </EmptyState>
</template>
