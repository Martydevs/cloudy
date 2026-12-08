<script setup lang="ts">
// Rejilla de sonidos: agrupada bajo un encabezado por categoría (con «Todos») o plana (un chip, favoritos). Una columna en
// teléfono, dos desde `sm`, tres desde `lg` y cuatro en pantallas anchas. El estado de cada tarjeta lo da el reproductor.
// El avance no se lee aquí: cada tarjeta recibe `positionOf` y lo lee solo mientras suena o está en pausa (leerlo aquí
// para todas hacía que un solo sonido redibujara la rejilla entera en cada cuadro).
import type { Sound } from '#shared/types/api'
import type { SoundPlayStatus } from '~/composables/useSoundPlayer'

const props = defineProps<{
  sounds: readonly Sound[]
  grouped: boolean
  selected: readonly string[]
  statusOf: (id: string) => SoundPlayStatus
  positionOf: (id: string) => number
}>()
const emit = defineEmits<{
  toggle: [sound: Sound]
  favorite: [sound: Sound]
  select: [id: string]
}>()

const groups = computed(() => (props.grouped ? groupSounds(props.sounds) : [{ category: '', sounds: [...props.sounds] }]))
const GRID = 'grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4'
</script>

<template>
  <div class="flex flex-col gap-6">
    <section v-for="group in groups" :key="group.category" class="flex flex-col gap-3" :aria-label="group.category || undefined">
      <h2 v-if="grouped" class="flex items-center gap-3 text-lg font-semibold">
        <span class="min-w-0 break-words">{{ group.category }}</span>
        <span class="text-sm font-normal text-base-content/70">{{ messages.soundboard.count(group.sounds.length) }}</span>
        <span class="h-px flex-1 bg-base-300" aria-hidden="true" />
      </h2>
      <ul :class="GRID" :aria-label="grouped ? `Sonidos de ${group.category}` : 'Sonidos'">
        <li v-for="sound in group.sounds" :key="sound.id">
          <SoundCard
            :sound="sound"
            :status="statusOf(sound.id)"
            :position-of="positionOf"
            :selected="selected.includes(sound.id)"
            @toggle="emit('toggle', $event)"
            @favorite="emit('favorite', $event)"
            @select="emit('select', $event)"
          />
        </li>
      </ul>
    </section>
  </div>
</template>
