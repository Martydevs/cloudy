<script setup lang="ts">
// Marco único de las páginas del dashboard: encabezado (volver, título, descripción, acciones), espaciado y ancho.
// - Sin `title` toma la etiqueta y la descripción de la sección activa (`navItems`); con `title` propio la descripción de la
//   sección NO se hereda (una canción o un video no llevan la descripción de «Canciones» o «YouTube»).
// - `title=""` o `hideTitle`: el `<h1>` queda solo para lectores de pantalla (páginas de detalle que cargan su nombre).
// - El título de la pestaña sale de aquí (`headTitle` si el visible no es el que debe llevar la pestaña).
// - El relleno bajo el contenido (barras de selección, bandejas) lo pone `AppShell`, no la página.
const props = withDefaults(defineProps<{
  title?: string
  description?: string
  /** Título de la pestaña, sin « · Cloudy»; por defecto, el título visible (o la sección). */
  headTitle?: string
  hideTitle?: boolean
  gap?: 'sm' | 'md' | 'lg' | 'xl'
  width?: 'default' | 'narrow' | 'form' | 'fluid'
}>(), { gap: 'md', width: 'default' })

defineSlots<{
  back?: () => unknown
  title?: (props: { titleId: string }) => unknown
  description?: () => unknown
  actions?: () => unknown
  default?: () => unknown
}>()

// Nombres completos: Tailwind solo ve literales.
const GAPS = { sm: 'gap-3 lg:gap-4', md: 'gap-4', lg: 'gap-6', xl: 'gap-8' } as const
// Dentro del `max-w-7xl` de `<main>` (`AppShell`): `narrow` para una columna de tarjetas (Mi perfil), `form` para los
// formularios de dos columnas (agendar y editar un día). `fluid` no añade clases: el ancho completo lo da el layout `calendar`.
const WIDTHS = { default: '', narrow: 'mx-auto w-full max-w-2xl', form: 'mx-auto w-full max-w-5xl', fluid: '' } as const

const slots = useSlots()
const nav = useCurrentNavItem()
const titleId = useId()

const fromNav = computed(() => props.title === undefined)
const shownTitle = computed(() => props.title ?? nav.value?.label ?? '')
const shownDescription = computed(() => props.description ?? (fromNav.value ? nav.value?.description : undefined))
const visible = computed(() => !props.hideTitle && (shownTitle.value !== '' || !!slots.title))
// Texto del `<h1>` oculto: lo visible si lo hay, si no la sección.
const srTitle = computed(() => shownTitle.value || nav.value?.label || '')

useHead({
  title: () => {
    const t = props.headTitle ?? (shownTitle.value || nav.value?.label)
    return t ? `${t} · Cloudy` : 'Cloudy'
  },
})
</script>

<template>
  <div class="flex flex-col" :class="[GAPS[gap], WIDTHS[width]]">
    <header v-if="visible || $slots.actions || $slots.back" class="flex flex-col gap-3">
      <slot name="back" />
      <div v-if="visible || $slots.actions" class="flex flex-wrap items-center justify-between gap-3">
        <!-- `flex-1 basis-64`: el título cede ancho antes de mandar las acciones a otra fila (solo bajan si no le quedan 16rem). -->
        <div v-if="visible" class="flex min-w-0 flex-1 basis-64 flex-col gap-1">
          <h1 :id="titleId" class="break-words text-2xl font-semibold"><slot name="title" :title-id="titleId">{{ shownTitle }}</slot></h1>
          <p v-if="shownDescription || $slots.description" class="text-base-content/70"><slot name="description">{{ shownDescription }}</slot></p>
        </div>
        <!-- En teléfono las acciones van en su propia fila a todo el ancho (una acción puede estirarse con `w-full sm:w-auto`). -->
        <div v-if="$slots.actions" class="flex w-full shrink-0 flex-wrap gap-2 sm:w-auto"><slot name="actions" /></div>
      </div>
    </header>
    <h1 v-if="!visible && srTitle" :id="titleId" class="sr-only">{{ srTitle }}</h1>
    <slot />
  </div>
</template>
