<script setup lang="ts">
// Letra de la canción por estrofas, solo lectura (feature 006, contracts/ui.md). Es texto real (nunca `v-html`): una `<p>` por
// estrofa con sus líneas separadas por saltos. Vive en un panel de altura limitada (change `canciones-copiar-letra`) que se
// desplaza con teclado bajo su encabezado fijo, para que el historial reciente quede cerca; «Ampliar letra» sube el tope.
import { LYRICS_MAX_LINES } from '#shared/constants/songs'

const props = defineProps<{ stanzas: string[][] }>()

const headingId = useId()
const panelId = useId()
const expanded = shallowRef(false)
const resizeLabel = computed(() => expanded.value ? messages.songs.lyricsPanel.compact : messages.songs.lyricsPanel.expand)
const lineCount = computed(() => props.stanzas.reduce((total, stanza) => total + stanza.length, 0))
</script>

<template>
  <section
    :id="panelId"
    class="min-w-0 overflow-y-auto rounded-box border border-base-300 bg-base-100 focus-visible:outline-2 focus-visible:outline-primary"
    :class="expanded ? 'max-h-[min(75dvh,48rem)]' : 'max-h-[min(45dvh,24rem)]'"
    :aria-labelledby="headingId"
    tabindex="0"
  >
    <header class="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-base-300 bg-base-100 px-4 py-3">
      <div class="min-w-0">
        <h2 :id="headingId" class="text-lg font-semibold">Letra</h2>
        <span class="text-sm text-base-content/70">{{ lineCount === 1 ? '1 línea' : `${lineCount} líneas` }}</span>
      </div>
      <!-- Botón con texto visible y relleno suave primario: el icono solo pasaba desapercibido en el encabezado. -->
      <button
        type="button"
        class="btn btn-primary btn-soft shrink-0"
        :aria-expanded="expanded"
        :aria-controls="panelId"
        @click="expanded = !expanded"
      >
        <Icon v-if="expanded" name="lucide:shrink" class="size-5" aria-hidden="true" />
        <Icon v-else name="lucide:expand" class="size-5" aria-hidden="true" />
        {{ resizeLabel }}
      </button>
    </header>
    <div class="flex flex-col gap-3 px-4 py-3">
      <p v-if="lineCount > LYRICS_MAX_LINES" role="alert" class="text-sm text-error">{{ messages.songs.present.lyricsTooLong }}</p>
      <div class="flex max-w-prose flex-col gap-5 text-base leading-relaxed sm:text-lg">
        <p v-for="(stanza, index) in stanzas" :key="index" class="whitespace-pre-line break-words">{{ stanza.join('\n') }}</p>
      </div>
    </div>
  </section>
</template>
