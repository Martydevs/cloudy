<script setup lang="ts">
// Barra global del panel de sonidos, compacta, en la esquina del encabezado: un solo botón alterna «Pausa» (si algo suena,
// congela todo) y «Reanudar» (si no suena nada, reanuda lo que congeló la pausa global; deshabilitado si tampoco hay nada en
// pausa), «Detener» silencia todo y lo vuelve al principio, el volumen global (0–100 %) se aplica a todos los sonidos y, tras
// un separador, «Subir sonido». Sin rótulos visibles: la región se llama «Reproducción global», el deslizador «Volumen
// global» y el porcentaje aparece en una burbuja que sigue a la perilla mientras se arrastra o tiene el foco del teclado.
// La razón del botón deshabilitado queda para lectores de pantalla (`sr-only`). En teléfono «Subir sonido» es solo el icono
// (su texto sigue siendo el nombre accesible) para que al deslizador le quede recorrido.
// Colocación: bajo `lg` va siempre anclada abajo, justo sobre la barra flotante del panel (`--mobile-bar-h`), y publica lo
// que ocupa en `--mobile-dock-h` para que bandejas, barras de selección y el relleno del contenido se apilen encima (lo suma
// `--mobile-nav-h`). Desde `lg` va en el encabezado; cuando su hueco pasa bajo la barra superior al bajar, se fija arriba
// al centro de la columna de contenido. El hueco conserva su alto, así que la página no salta.
import { breakpointsTailwind } from '@vueuse/core'

const props = defineProps<{ anyPlaying: boolean, anyActive: boolean, canResume: boolean }>()
const volume = defineModel<number>('volume', { required: true })
const emit = defineEmits<{ resume: [], pause: [], stop: [], upload: [] }>()

const m = messages.soundboard
const p = m.player
const uid = useId()

// ---- colocación
const anchor = useTemplateRef<HTMLElement>('anchor')
const bar = useTemplateRef<HTMLElement>('bar')
const isDesktop = useBreakpoints(breakpointsTailwind).greaterOrEqual('lg')
const anchorHidden = ref(false)
useIntersectionObserver(anchor, ([entry]) => {
  // Fuera de vista por arriba (bajo la barra superior de 4 rem), no por abajo.
  anchorHidden.value = !!entry && !entry.isIntersecting && entry.boundingClientRect.top < 64
}, { rootMargin: '-64px 0px 0px 0px' })
const stuck = computed(() => isDesktop.value && anchorHidden.value)

const { height: barHeight } = useElementSize(bar, undefined, { box: 'border-box' })
watchEffect(() => {
  if (!import.meta.client) return
  const root = document.documentElement
  const size = barHeight.value >= 0 && bar.value ? bar.value.offsetHeight : 0
  if (isDesktop.value || size <= 0) root.style.removeProperty('--mobile-dock-h')
  // Su alto más la separación de 0.5 rem sobre la barra flotante.
  else root.style.setProperty('--mobile-dock-h', `${Math.ceil(size + 8)}px`)
})
onScopeDispose(() => {
  if (import.meta.client) document.documentElement.style.removeProperty('--mobile-dock-h')
})
const percent = computed({
  get: () => Math.round(volume.value * 100),
  set: (value: number) => {
    volume.value = Math.min(1, Math.max(0, value / 100))
  },
})
const volumeIcon = computed(() => (percent.value === 0 ? 'lucide:volume-x' : percent.value < 50 ? 'lucide:volume-1' : 'lucide:volume-2'))

// ---- Pausa / Reanudar en un solo botón
const toggleMode = computed<'pause' | 'resume'>(() => (props.anyPlaying ? 'pause' : 'resume'))
const toggleDisabled = computed(() => !props.anyPlaying && !props.canResume)
const toggleLabel = computed(() => (toggleMode.value === 'pause' ? p.pauseAll : p.resumeAll))

function onToggle() {
  if (toggleMode.value === 'pause') emit('pause')
  else emit('resume')
}

// ---- burbuja del volumen: visible al arrastrar (puntero) o con el foco del teclado
const dragging = ref(false)
const keyboardFocus = ref(false)
const bubbleVisible = computed(() => dragging.value || keyboardFocus.value)
// Centro de la perilla: el recorrido útil del control es su ancho menos la perilla (`--range-thumb-size`).
const bubbleLeft = computed(() => `calc(${percent.value}% + (${(50 - percent.value) / 100}) * var(--range-thumb-size))`)

useEventListener('pointerup', () => {
  dragging.value = false
})
useEventListener('pointercancel', () => {
  dragging.value = false
})

function onFocus(event: FocusEvent) {
  const target = event.target as HTMLElement
  try {
    keyboardFocus.value = target.matches(':focus-visible')
  }
  catch {
    keyboardFocus.value = false
  }
}

function onKeydown() {
  // Una flecha tras un clic con el ratón también es uso del teclado.
  keyboardFocus.value = true
}
</script>

<template>
  <!-- Hueco en el encabezado (solo desde `lg`; en teléfono no ocupa sitio) que observa el desplazamiento. -->
  <div ref="anchor" class="contents lg:block lg:min-h-16 lg:w-[30rem] lg:shrink-0">
    <section
      ref="bar"
      :data-stuck="stuck ? '' : undefined"
      class="fixed inset-x-3 bottom-[calc(var(--mobile-bar-h,0px)+0.5rem)] z-30 flex min-w-0 items-center gap-2 rounded-box border border-base-300 bg-base-100 p-2 shadow-lg lg:w-[30rem]"
      :class="stuck
        ? 'lg:inset-x-auto lg:bottom-auto lg:left-[calc(50vw_+_var(--app-sidebar-w,16rem)_/_2)] lg:top-[calc(var(--app-header-h,4rem)_+_0.5rem)] lg:-translate-x-1/2'
        : 'lg:static lg:shadow-none'"
      :aria-label="p.region"
    >
      <button
        type="button"
        class="btn btn-square btn-primary shrink-0"
        :aria-label="toggleLabel"
        :aria-describedby="toggleDisabled ? `${uid}-hint` : undefined"
        :disabled="toggleDisabled"
        @click="onToggle"
      >
        <Icon :name="toggleMode === 'pause' ? 'lucide:pause' : 'lucide:play'" class="size-5" aria-hidden="true" />
      </button>
      <button type="button" class="btn btn-square shrink-0" :aria-label="p.stopAll" :disabled="!anyActive" @click="emit('stop')">
        <Icon name="lucide:square" class="size-5" aria-hidden="true" />
      </button>
      <span :id="`${uid}-hint`" class="sr-only">{{ p.idle }}</span>

      <Icon :name="volumeIcon" class="ml-1 size-5 shrink-0 text-base-content/70" aria-hidden="true" />
      <!-- daisyUI mide el control con `--range-thumb-size` (alto, perilla y relleno): 44 px para que se arrastre con el dedo.
           Va en el propio `input` (`.range` pone su valor por defecto y taparía uno heredado) y también en el
             contenedor, del que la hereda la burbuja para quedar centrada sobre la perilla. -->
      <div class="relative min-w-0 flex-1 [--range-thumb-size:2.75rem]">
        <input
          :id="`${uid}-volume`"
          v-model.number="percent"
          type="range"
          min="0"
          max="100"
          step="5"
          class="range range-primary w-full [--range-thumb-size:2.75rem]"
          :aria-label="p.volume"
          :aria-valuetext="`${percent} %`"
          @pointerdown="dragging = true"
          @focus="onFocus"
          @blur="keyboardFocus = false"
          @keydown="onKeydown"
        >
        <span
          data-volume-bubble
          class="pointer-events-none absolute bottom-full z-10 mb-2 -translate-x-1/2 rounded-field bg-neutral px-2 py-1 text-sm font-medium tabular-nums text-neutral-content shadow-md motion-safe:transition-opacity"
          :class="bubbleVisible ? 'opacity-100' : 'opacity-0'"
          :style="{ left: bubbleLeft }"
          aria-hidden="true"
        >{{ percent }}%</span>
      </div>

      <div class="h-8 w-px shrink-0 bg-base-300" aria-hidden="true" />

      <button type="button" class="btn btn-primary btn-square shrink-0 sm:w-auto sm:px-4" @click="emit('upload')">
        <Icon name="lucide:upload" class="size-5" aria-hidden="true" />
        <span class="sr-only sm:not-sr-only">{{ m.upload }}</span>
      </button>
    </section>
  </div>
</template>
