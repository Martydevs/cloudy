<script setup lang="ts">
// Armazón de las páginas del equipo: menú, barra, avisos, bandejas y el contenido. Lo usan los layouts `dashboard`
// (contenido centrado, hasta `max-w-7xl`), `calendar` (`fluid`: todo el ancho de la columna) y `assistant` (`chat`: la
// columna entera, sin relleno y a todo el alto, para que el hilo se desplace dentro y la caja de mensaje quede abajo; con
// las ranuras `sidebar` y `menu` pone su propio menú lateral y su hoja móvil). Sin ranuras, los menús son los de siempre.
// Desde `lg`: menú lateral (`AppSidebar`) y barra superior. Bajo `lg`: la barra flota abajo (`AppTopbar`) y su
// «Abrir menú» abre el menú móvil (`AppMobileMenu`) en una hoja inferior (`BottomDrawer`, un `<dialog>` nativo: el
// foco atrapado, Esc y el bloqueo del scroll son suyos; aquí solo se guarda si está abierto).
import { breakpointsTailwind } from '@vueuse/core'

const props = withDefaults(defineProps<{ fluid?: boolean, chat?: boolean }>(), { fluid: false, chat: false })

const router = useRouter()
const mobileOpen = ref(false)
// El menú móvil se carga con la primera apertura y ya no se desmonta: sigue ahí mientras la hoja baja y al reabrir.
const menuOpened = ref(false)
// `initOnMounted` evita un desajuste de hidratación: el SSR no conoce el localStorage.
const collapsed = useLocalStorage('cloudy-sidebar-collapsed', false, { initOnMounted: true })
const isDesktop = useBreakpoints(breakpointsTailwind).greaterOrEqual('lg')
const slots = useSlots()
// Ancho del menú lateral en escritorio (`w-64`/`w-20` de AppSidebar), publicado como `--app-sidebar-w` para centrar lo
// que flota abajo sobre la columna de contenido (barra de selección de YouTube).
const sidebarWidth = computed(() => (collapsed.value && isDesktop.value ? '5rem' : '16rem'))

const { pendingCount, pendingUsers } = usePulse()
usePulsePolling()
const badges = computed(() => ({ '/solicitudes': pendingCount.value, '/usuarios': pendingUsers.value }))

const upload = useUploadDialog()
// Bandeja de descargas de YouTube (feature 005): se monta, diferida, solo cuando hay trabajos.
const youtubeDownloads = useYoutubeDownloads()
const youtubeDrive = useYoutubeDriveImport()
const youtubeSoundboard = useYoutubeSoundboardImport()
/** La bandeja de YouTube: descargas, «Guardar en el drive» o «Mover a soundboard». */
const youtubeTray = computed(() => youtubeDownloads.active.value || youtubeDrive.hasImports.value || youtubeSoundboard.hasImports.value)
const presentations = useSongPresentations()
// Bandeja de reproducción (YouTube, pista larga, efectos): se ve con algo sonando o en pausa fuera de sus controles
// completos (`useMediaTray`). No se decide por la dirección sino por lo que está montado: si la página de una pista no
// carga (404, error), no hay controles en ella y la bandeja es lo único que pausa o cierra lo que suena; una navegación
// cancelada no desmonta nada y no la muestra. Lo que suena no depende de este componente: sigue al cambiar de layout.
const mediaTray = useMediaTray()
// Relleno inferior del alto real de las bandejas abiertas para que no tapen el último contenido (la de Canciones se apoya
// encima de la de YouTube y la del reproductor encima de las dos: su relleno suma las tres; `--audio-tray-h` vale 0 sin ella).
// Bajo `lg` siempre se suma la barra flotante (`--mobile-nav-h`, que vale 0 desde `lg`): cada alto se cuenta una sola vez.
// La barra de selección (`--selection-bar-h`, solo su alto, 0 sin selección; `useSelectionBarInset`) se apila sobre todo
// bajo `lg` y se suma; desde `lg` flota junto a las bandejas (`bottom-4`), así que manda la mayor de las dos. Su separación
// de 1rem va como `min(alto, 1rem)`: vale 0 sin barra, y sin selección el relleno queda igual que siempre.
// Clases completas: Tailwind solo ve literales.
const trayPadding = computed(() => {
  if (presentations.hasItems.value) return 'pb-[calc(var(--mobile-nav-h,0px)+var(--youtube-tray-h,0px)+var(--song-tray-h,12rem)+var(--audio-tray-h,0px)+var(--selection-bar-h,0px)+1.5rem)] lg:pb-[max(calc(var(--youtube-tray-h,0px)+var(--song-tray-h,12rem)+var(--audio-tray-h,0px)+1.5rem),calc(var(--selection-bar-h,0px)+min(var(--selection-bar-h,0px),1rem)+1rem))]'
  if (youtubeTray.value) return 'pb-[calc(var(--mobile-nav-h,0px)+var(--youtube-tray-h,18rem)+var(--audio-tray-h,0px)+var(--selection-bar-h,0px)+1.5rem)] lg:pb-[max(calc(var(--youtube-tray-h,18rem)+var(--audio-tray-h,0px)+1.5rem),calc(var(--selection-bar-h,0px)+min(var(--selection-bar-h,0px),1rem)+1rem))]'
  return 'pb-[calc(var(--mobile-nav-h,0px)+var(--audio-tray-h,0px)+var(--selection-bar-h,0px)+1rem)] lg:pb-[max(calc(var(--audio-tray-h,0px)+1rem),calc(var(--selection-bar-h,0px)+min(var(--selection-bar-h,0px),1rem)+1rem))]'
})

// El menú móvil se cierra al navegar y al pasar a escritorio; volver a un ancho menor no lo reabre.
// `afterEach` y no `useRoute()`: la ruta se actualiza recién cuando la página nueva terminó de
// cargar, y para entonces la persona pudo haber vuelto a abrir el menú.
onScopeDispose(router.afterEach(() => {
  mobileOpen.value = false
}))
watch(isDesktop, (desktop) => {
  if (desktop) mobileOpen.value = false
})
watch(mobileOpen, (open) => {
  if (open) menuOpened.value = true
})

// El contenido del menú va en su propio chunk (no pesa en la carga inicial). Bajo `lg` se pide con la página ya lista,
// para que la primera apertura no muestre la hoja vacía.
// Un layout que trae su propio menú (ranura `menu`, el asistente) pide el suyo: este no se llegaría a pintar.
onNuxtReady(() => {
  if (!isDesktop.value && !slots.menu) import('~/components/app/AppMobileMenu.vue')
})

const drawer = useTemplateRef<{ focusContent: () => void }>('drawer')
const closeMenu = () => { mobileOpen.value = false }
const menuReady = () => drawer.value?.focusContent()
const toggleCollapse = () => { collapsed.value = !collapsed.value }

// Con `chat`, el armazón mide el alto de la ventana y el contenido no hace crecer la página: el hilo se desplaza dentro.
const mainClass = computed(() => {
  if (props.chat) return 'flex min-h-0 flex-col'
  return props.fluid ? 'p-3 lg:p-4' : 'mx-auto max-w-7xl p-4 lg:p-6'
})
</script>

<template>
  <div
    class="flex flex-col bg-base-200 lg:grid lg:grid-cols-[auto_minmax(0,1fr)]"
    :class="props.chat ? 'h-dvh overflow-hidden' : 'min-h-dvh'"
    :style="{ '--app-sidebar-w': sidebarWidth }"
  >
    <!-- En el DOM el contenido va antes que el menú lateral (así se tabula desde siempre); la rejilla los coloca desde `lg`. -->
    <div class="relative flex min-w-0 flex-1 flex-col lg:col-start-2 lg:row-start-1" :class="{ 'min-h-0': props.chat }">
      <a
        href="#contenido"
        class="btn btn-primary absolute left-2 top-2 z-50 -translate-y-20 focus:translate-y-0"
      >Saltar al contenido</a>
      <AppTopbar :menu-open="mobileOpen" @toggle-menu="mobileOpen = !mobileOpen" />
      <!-- Arriba de la columna (bajo la barra superior desde `lg`): los avisos se centran sobre ella, no sobre el viewport. -->
      <AppToast />
      <!-- Aviso «Día activo»: lo llena el pulso; sin días en proceso no ocupa espacio. -->
      <ActiveWorkDayBanner />
      <!-- Relleno inferior: bajo `lg`, la barra flotante (`--mobile-nav-h`); con una bandeja abierta, además su alto real. -->
      <main
        id="contenido"
        tabindex="-1"
        class="w-full flex-1 outline-none"
        :class="[mainClass, trayPadding]"
      >
        <!-- Filtro de texto puesto desde el panel de búsqueda (`?buscar=`), con «Quitar filtro». -->
        <PageSearchNotice />
        <slot />
      </main>
    </div>
    <!-- Solo desde `lg`: `hidden` lo saca del orden de tabulación y del árbol de accesibilidad en pantallas angostas. -->
    <div class="z-40 hidden lg:sticky lg:top-0 lg:col-start-1 lg:row-start-1 lg:block lg:h-dvh lg:overflow-hidden">
      <slot name="sidebar" :collapsed="collapsed && isDesktop" :toggle-collapse="toggleCollapse">
        <AppSidebar
          :collapsed="collapsed && isDesktop"
          :badges="badges"
          @toggle-collapse="toggleCollapse"
        />
      </slot>
    </div>
    <BottomDrawer
      id="app-mobile-menu"
      ref="drawer"
      :open="mobileOpen"
      title="Menú"
      close-label="Cerrar menú"
      fallback-focus="#contenido"
      @close="mobileOpen = false"
    >
      <template v-if="menuOpened">
        <slot name="menu" :navigate="closeMenu" :ready="menuReady">
          <LazyAppMobileMenu :badges="badges" @navigate="closeMenu" @ready="menuReady" />
        </slot>
      </template>
    </BottomDrawer>
    <LazyUploadDialog v-if="upload.isOpen.value" :folder-id="upload.folderId.value" @close="upload.close()" @uploaded="upload.notifyUploaded()" />
    <LazyYoutubeDownloadTray v-if="youtubeTray" />
    <LazySongPresentationTray v-if="presentations.hasItems.value" />
    <LazyMediaTray v-if="mediaTray.visible.value" />
  </div>
</template>
