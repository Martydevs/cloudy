<script setup lang="ts">
// UI generada por el modelo (json-render): pinta un `Spec` con los componentes del catálogo (`shared/generative-ui.ts`,
// implementados en `app/utils/generative-ui.ts`). El estado que el spec trae en `/state` (que llega por partes mientras se
// transmite) siembra un almacén propio; lo que la persona escribe o marca no se pisa con lo que siga llegando.
// Es pesado (json-render + zod): úsalo como `<LazyChatGenerativeUi>` detrás de `v-if` (solo cuando hay un spec).
import { JSONUIProvider, Renderer, createStateStore } from '@json-render/vue'
import type { Spec } from '@json-render/core'
import { flattenToPointers } from '@json-render/core/store-utils'

const props = withDefaults(defineProps<{
  spec: Spec | null
  /** El spec todavía se está transmitiendo. */
  loading?: boolean
}>(), { loading: false })

const store = createStateStore()
const handlers = generativeUiHandlers(store)

// Lo último que se sembró en cada ruta. Una ruta se actualiza mientras siga con ese valor (la persona no la tocó); si la
// persona la cambió, se respeta. `flattenToPointers` trata un arreglo como un valor: `/pendientes` llega primero como `[]`
// y luego con sus elementos, y con la regla «solo rutas vacías» la lista se quedaba vacía.
const seeded = new Map<string, string>()

// Se vigila el contenido (serializado), no la referencia: mientras se transmite, el objeto `state` puede ser el mismo.
watch(() => props.spec?.state ? JSON.stringify(props.spec.state) : '', () => {
  const state = props.spec?.state
  if (!state) return
  const changes: Record<string, unknown> = {}
  for (const [path, value] of Object.entries(flattenToPointers(state))) {
    const current = store.get(path)
    const untouched = current === undefined || seeded.get(path) === JSON.stringify(current)
    if (untouched && JSON.stringify(current) !== JSON.stringify(value)) {
      changes[path] = value
      seeded.set(path, JSON.stringify(value))
    }
  }
  if (Object.keys(changes).length) store.update(changes)
}, { immediate: true })
</script>

<template>
  <div class="min-w-0" :aria-busy="loading || undefined">
    <JSONUIProvider :registry="generativeUiRegistry" :store="store" :handlers="handlers">
      <Renderer :spec="spec" :registry="generativeUiRegistry" :loading="loading" />
    </JSONUIProvider>
  </div>
</template>
