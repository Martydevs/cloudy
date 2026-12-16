<script setup lang="ts">
// Tarjeta de una historia del catálogo de componentes del asistente (`/asistente`): título, para qué sirve, los
// componentes que usa y la demostración. Solo para esa página: no es parte de `ui/chatbot/`.
defineProps<{
  title: string
  description: string
  /** Componentes de `ui/chatbot/` que muestra. */
  components: string[]
}>()

const headingId = useId()
</script>

<template>
  <section class="card min-w-0 border border-base-300 bg-base-100" :aria-labelledby="headingId">
    <div class="card-body min-w-0 gap-4 p-4 sm:p-6">
      <header class="flex flex-col gap-2">
        <h2 :id="headingId" class="card-title text-lg">{{ title }}</h2>
        <p class="text-base-content/70">{{ description }}</p>
        <ul class="flex flex-wrap gap-1" aria-label="Componentes">
          <li v-for="name in components" :key="name" class="badge badge-ghost font-mono text-xs">{{ name }}</li>
        </ul>
      </header>
      <div class="min-w-0">
        <slot />
      </div>
    </div>
  </section>
</template>
