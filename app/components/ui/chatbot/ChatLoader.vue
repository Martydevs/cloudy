<script setup lang="ts">
// Indicadores de carga del asistente (port de `Loader` de prompt-kit): doce variantes en tres tamaños. Es un `role="status"`:
// las variantes de texto se leen tal cual y las demás anuncian `label`. Con movimiento reducido quedan quietas.
import type { ChatLoaderVariant, ChatSize } from '~/utils/chatbot'

const props = withDefaults(defineProps<{
  variant?: ChatLoaderVariant
  size?: ChatSize
  /** Texto de las variantes `text-blink`, `text-shimmer` y `loading-dots`. */
  text?: string
  /** Lo que se anuncia en las variantes sin texto. */
  label?: string
}>(), { variant: 'circular', size: 'md', text: 'Pensando', label: 'Cargando' })

// Clases completas: Tailwind solo ve literales.
const BOX = { sm: 'size-4', md: 'size-5', lg: 'size-6' } as const
const ROW = { sm: 'h-4', md: 'h-5', lg: 'h-6' } as const
const TEXT = { sm: 'text-xs', md: 'text-sm', lg: 'text-base' } as const
const DOT = { sm: 'size-1.5', md: 'size-2', lg: 'size-2.5' } as const
const TYPING_DOT = { sm: 'size-1', md: 'size-1.5', lg: 'size-2' } as const
const PULSE_DOT = { sm: 'size-1', md: 'size-2', lg: 'size-3' } as const
const WAVE_BAR = { sm: 'w-0.5', md: 'w-0.5', lg: 'w-1' } as const
const BARS = { sm: 'h-4 gap-1', md: 'h-5 gap-1.5', lg: 'h-6 gap-2' } as const
const BAR = { sm: 'w-1', md: 'w-1.5', lg: 'w-2' } as const
const CURSOR = { sm: 'h-3 w-1.5', md: 'h-4 w-2', lg: 'h-5 w-2.5' } as const
const WAVE_HEIGHTS = { sm: [6, 9, 12, 9, 6], md: [8, 12, 16, 12, 8], lg: [10, 15, 20, 15, 10] } as const

/** Aspas del cargador clásico: giran alrededor del centro de la caja. */
const CLASSIC = { sm: { box: 16, h: 5, w: 1.5 }, md: { box: 20, h: 6, w: 2 }, lg: { box: 24, h: 7, w: 2.5 } } as const
const spoke = (i: number) => {
  const { box, h, w } = CLASSIC[props.size]
  return {
    height: `${h}px`,
    width: `${w}px`,
    marginLeft: `${-w / 2}px`,
    transformOrigin: `${w / 2}px ${box / 2}px`,
    transform: `rotate(${i * 30}deg)`,
    animationDelay: `${(i - 12) * 0.1}s`,
  }
}

const textual = computed(() => ['text-blink', 'text-shimmer', 'loading-dots'].includes(props.variant))
</script>

<template>
  <span role="status" class="inline-flex items-center" :data-variant="variant">
    <span v-if="variant === 'classic'" class="relative inline-block" :class="BOX[size]">
      <span
        v-for="i in 12"
        :key="i"
        class="absolute left-1/2 top-0 rounded-full bg-primary animate-chat-spinner-fade motion-reduce:animate-none"
        :style="spoke(i - 1)"
      />
    </span>
    <span v-else-if="variant === 'pulse'" class="relative inline-block" :class="BOX[size]">
      <span class="absolute inset-0 rounded-full border-2 border-primary animate-chat-thin-pulse motion-reduce:animate-none" />
    </span>
    <span v-else-if="variant === 'pulse-dot'" class="inline-block rounded-full bg-primary animate-chat-pulse-dot motion-reduce:animate-none" :class="PULSE_DOT[size]" />
    <span v-else-if="variant === 'dots'" class="inline-flex items-center gap-1" :class="ROW[size]">
      <span
        v-for="i in 3"
        :key="i"
        class="rounded-full bg-primary animate-chat-bounce-dots motion-reduce:animate-none"
        :class="DOT[size]"
        :style="{ animationDelay: `${(i - 1) * 160}ms` }"
      />
    </span>
    <span v-else-if="variant === 'typing'" class="inline-flex items-center gap-1" :class="ROW[size]">
      <span
        v-for="i in 3"
        :key="i"
        class="rounded-full bg-primary animate-chat-typing motion-reduce:animate-none"
        :class="TYPING_DOT[size]"
        :style="{ animationDelay: `${(i - 1) * 250}ms` }"
      />
    </span>
    <span v-else-if="variant === 'wave'" class="inline-flex items-center gap-0.5" :class="ROW[size]">
      <span
        v-for="(height, i) in WAVE_HEIGHTS[size]"
        :key="i"
        class="rounded-full bg-primary animate-chat-wave motion-reduce:animate-none"
        :class="WAVE_BAR[size]"
        :style="{ height: `${height}px`, animationDelay: `${i * 100}ms` }"
      />
    </span>
    <span v-else-if="variant === 'bars'" class="inline-flex" :class="BARS[size]">
      <span
        v-for="i in 3"
        :key="i"
        class="h-full bg-primary animate-chat-wave-bars motion-reduce:animate-none"
        :class="BAR[size]"
        :style="{ animationDelay: `${(i - 1) * 0.2}s` }"
      />
    </span>
    <span v-else-if="variant === 'terminal'" class="inline-flex items-center gap-1" :class="ROW[size]">
      <span class="font-mono text-primary" :class="TEXT[size]" aria-hidden="true">&gt;</span>
      <span class="bg-primary animate-chat-blink motion-reduce:animate-none" :class="CURSOR[size]" />
    </span>
    <span v-else-if="variant === 'text-blink'" class="font-medium animate-chat-text-blink motion-reduce:animate-none" :class="TEXT[size]">{{ text }}</span>
    <ChatTextShimmer v-else-if="variant === 'text-shimmer'" :class="TEXT[size]">{{ text }}</ChatTextShimmer>
    <span v-else-if="variant === 'loading-dots'" class="inline-flex items-center font-medium" :class="TEXT[size]">
      <span>{{ text }}</span>
      <span aria-hidden="true" class="inline-flex">
        <span class="animate-chat-loading-dots [animation-delay:0.2s] motion-reduce:animate-none">.</span>
        <span class="animate-chat-loading-dots [animation-delay:0.4s] motion-reduce:animate-none">.</span>
        <span class="animate-chat-loading-dots [animation-delay:0.6s] motion-reduce:animate-none">.</span>
      </span>
    </span>
    <span v-else class="inline-block animate-spin rounded-full border-2 border-primary border-t-transparent motion-reduce:animate-none" :class="BOX[size]" />
    <span v-if="!textual" class="sr-only">{{ label }}</span>
  </span>
</template>
