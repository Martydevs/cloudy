<script setup lang="ts">
// Respuesta que aparece poco a poco (port de `ResponseStream` de prompt-kit): un texto o un `AsyncIterable<string>`
// (`useTextStream`). `typewriter` escribe letra a letra; `fade` hace aparecer cada palabra. Emite `complete` al terminar.
import type { TextStreamMode, TextStreamSource } from '~/composables/useTextStream'

const props = withDefaults(defineProps<{
  textStream: TextStreamSource
  mode?: TextStreamMode
  /** 1 (más lento) a 100 (más rápido). */
  speed?: number
  as?: string
  fadeDuration?: number
  segmentDelay?: number
  characterChunkSize?: number
}>(), { mode: 'typewriter', speed: 20, as: 'div', fadeDuration: undefined, segmentDelay: undefined, characterChunkSize: undefined })
const emit = defineEmits<{ complete: [] }>()

const stream = useTextStream(() => props.textStream, {
  mode: () => props.mode,
  speed: () => props.speed,
  fadeDuration: () => props.fadeDuration,
  segmentDelay: () => props.segmentDelay,
  characterChunkSize: () => props.characterChunkSize,
  onComplete: () => emit('complete'),
})
const { displayedText, segments } = stream
const isSpace = (text: string) => /^\s+$/.test(text)

defineExpose({ pause: stream.pause, resume: stream.resume, restart: stream.start, isComplete: stream.isComplete })
</script>

<template>
  <component :is="as" class="whitespace-pre-wrap">
    <template v-if="mode === 'fade'">
      <span
        v-for="segment in segments"
        :key="`${segment.text}-${segment.index}`"
        class="inline-block opacity-0 animate-chat-fade-in motion-reduce:animate-none motion-reduce:opacity-100"
        :class="{ 'whitespace-pre': isSpace(segment.text) }"
        :style="{ animationDelay: `${segment.index * stream.segmentDelay()}ms`, animationDuration: `${stream.fadeDuration()}ms` }"
      >{{ segment.text }}</span>
    </template>
    <template v-else>{{ displayedText }}</template>
  </component>
</template>
