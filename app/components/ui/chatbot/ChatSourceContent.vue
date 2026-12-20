<script setup lang="ts">
// Tarjeta de `ChatSource`: dominio, título y descripción. Su enlace sale del orden de tabulación (el de la píldora ya
// lleva ahí) y su texto describe a la píldora para los lectores de pantalla.
defineProps<{ title: string, description: string }>()

const source = injectChat(CHAT_SOURCE, 'ChatSourceContent', 'ChatSource')
// Plantilla: `span` (no `div`): la cita va dentro de un párrafo y un `div` ahí cierra el `<p>` y rompe la hidratación. Cerrada es `hidden` (no solo invisible, como la deja daisyUI): si no, una cita cerca del borde ensancha la página. Su texto sigue sirviendo de `aria-describedby`.
</script>

<template>
  <span class="dropdown-content z-20 hidden w-72 group-hover/source:block group-focus-within/source:block max-w-[calc(100vw-2rem)] rounded-box border border-base-300 bg-base-100 shadow-md sm:w-80">
    <a :href="source.href" target="_blank" rel="noopener noreferrer" tabindex="-1" class="flex flex-col gap-2 p-3">
      <span class="truncate text-sm text-primary">{{ source.domain }}</span>
      <span :id="source.descriptionId" class="flex flex-col gap-1">
        <span class="line-clamp-2 text-sm font-medium">{{ title }}</span>
        <span class="line-clamp-2 text-sm text-base-content/70">{{ description }}</span>
      </span>
    </a>
  </span>
</template>
