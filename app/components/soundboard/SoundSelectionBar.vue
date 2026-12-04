<script setup lang="ts">
// Acciones de la selección del panel de sonidos sobre la barra común (`ui/SelectionBar`): agregar a un pack, quitar del pack
// abierto (solo dentro de un pack) y eliminar (el audio va a la papelera del drive).
withDefaults(defineProps<{ count: number, inPack?: boolean, busy?: boolean }>(), { inPack: false, busy: false })
const emit = defineEmits<{ pack: [], unpack: [], remove: [], clear: [] }>()
const m = messages.soundboard
</script>

<template>
  <SelectionBar :count="count" @clear="emit('clear')">
    <button type="button" class="btn btn-primary" :disabled="busy" @click="emit('pack')">
      <Icon name="lucide:package-plus" class="size-5" aria-hidden="true" />
      {{ m.packs.add }}
    </button>
    <button v-if="inPack" type="button" class="btn" :disabled="busy" @click="emit('unpack')">
      <Icon name="lucide:package-minus" class="size-5" aria-hidden="true" />
      {{ m.packs.removeFromPack }}
    </button>
    <button type="button" class="btn btn-error btn-soft" :disabled="busy" @click="emit('remove')">
      <Icon name="lucide:trash-2" class="size-5" aria-hidden="true" />
      {{ m.remove.action }}
    </button>
  </SelectionBar>
</template>
