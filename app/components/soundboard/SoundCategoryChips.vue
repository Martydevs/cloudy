<script setup lang="ts">
// Fila de filtros del panel de sonidos: «Todos», «Favoritos» (estrella) y una por categoría escrita al subir. Se desplaza
// en horizontal dentro de su contenedor (nunca la página) y cada chip dice con `aria-pressed` si está elegido.
import { categoryTone } from '#shared/validation/soundboard'
import type { SoundChip } from '~/composables/useSounds'

defineProps<{ categories: readonly string[] }>()
const chip = defineModel<SoundChip>({ required: true })
const m = messages.soundboard.chips

const DOT = { primary: 'bg-primary', secondary: 'bg-secondary', accent: 'bg-accent', info: 'bg-info', success: 'bg-success' } as const
</script>

<template>
  <div role="group" :aria-label="m.label" class="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
    <button
      type="button"
      class="btn shrink-0 rounded-full"
      :class="chip === 'all' ? 'btn-primary' : 'btn-soft'"
      :aria-pressed="chip === 'all'"
      @click="chip = 'all'"
    >
      {{ m.all }}
    </button>
    <button
      type="button"
      class="btn shrink-0 rounded-full"
      :class="chip === 'favorites' ? 'btn-primary' : 'btn-soft'"
      :aria-pressed="chip === 'favorites'"
      @click="chip = 'favorites'"
    >
      <Icon name="lucide:star" mode="svg" class="size-4" :class="{ '[&_path]:fill-current': chip === 'favorites' }" aria-hidden="true" />
      {{ m.favorites }}
    </button>
    <button
      v-for="category in categories"
      :key="category"
      type="button"
      class="btn shrink-0 rounded-full"
      :class="chip === `cat:${category}` ? 'btn-primary' : 'btn-soft'"
      :aria-pressed="chip === `cat:${category}`"
      @click="chip = `cat:${category}`"
    >
      <span class="size-2 rounded-full" :class="chip === `cat:${category}` ? 'bg-primary-content' : DOT[categoryTone(category)]" aria-hidden="true" />
      {{ category }}
    </button>
  </div>
</template>
