<script setup lang="ts">
// Botón «Copiar código». Escribe con la API del portapapeles (como `SongActions`: `useClipboard().copy()` resolvería aunque
// no copiara) y confirma en el propio botón durante 2 s, anunciado en una región `status`.
const props = defineProps<{ code: string }>()

const state = ref<'idle' | 'copied' | 'failed'>('idle')
const { start } = useTimeoutFn(() => { state.value = 'idle' }, 2000, { immediate: false })

async function copy() {
  try {
    if (!navigator.clipboard?.writeText) throw new Error('sin portapapeles')
    await navigator.clipboard.writeText(props.code)
    state.value = 'copied'
  }
  catch {
    state.value = 'failed'
  }
  start()
}

const LABELS = { idle: 'Copiar código', copied: 'Código copiado', failed: 'No se pudo copiar' } as const
</script>

<template>
  <span class="inline-flex">
    <button type="button" class="btn btn-ghost btn-square" :aria-label="LABELS.idle" @click="copy">
      <Icon :name="state === 'copied' ? 'lucide:check' : state === 'failed' ? 'lucide:x' : 'lucide:copy'" class="size-4" aria-hidden="true" />
    </button>
    <span class="sr-only" role="status">{{ state === 'idle' ? '' : LABELS[state] }}</span>
  </span>
</template>
