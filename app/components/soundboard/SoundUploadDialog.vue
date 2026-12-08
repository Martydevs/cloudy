<script setup lang="ts">
// «Subir sonidos»: elegir varios audios, editar el nombre y la categoría de cada uno y subirlos de uno en uno con su
// progreso y resultado. La lógica del lote vive en `useSoundBatchUpload`; aquí solo la lista, el foco y abrir / cerrar.
// Al terminar un envío, los sonidos nuevos llegan juntos a la página (`uploaded`, una sola vez) y, si todas las filas
// quedaron guardadas, el diálogo se cierra; si alguna falló o no se pudo enviar, sigue abierto con su resultado.
// Mientras se envía no se puede cerrar (ni con Escape), pero el botón «Cerrar» pasa a ser «Cancelar subida»: los audios
// pueden pesar 250 MB y nadie debe quedar atrapado hasta que terminen.
// Se carga diferido (`LazySoundUploadDialog`).
import { SOUND_ACCEPT, SOUND_UPLOAD_BATCH_MAX } from '#shared/constants/soundboard'
import type { Sound } from '#shared/types/api'
import type { SoundUploadFocus } from '~/composables/useSoundBatchUpload'
import SoundUploadRow from './SoundUploadRow.vue'

defineProps<{ categories: readonly string[] }>()
const emit = defineEmits<{ close: [], uploaded: [sounds: Sound[]] }>()

const m = messages.soundboard.uploadDialog
const dialog = useTemplateRef<HTMLDialogElement>('dialog')
const picker = useTemplateRef<HTMLInputElement>('picker')
const closeButton = useTemplateRef<HTMLButtonElement>('closeButton')
const uid = useId()
const rowPrefix = (id: number) => `${uid}-row-${id}`

const { items, busy, canceling, notice, canSubmit, listFull, add, remove: removeItem, clear, submit: submitItems, cancel, editCategory } = useSoundBatchUpload()

function pick(event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files ?? [])
  // Elegir otra vez los mismos archivos tiene que volver a avisar.
  input.value = ''
  add(files)
}

function remove(id: number) {
  removeItem(id)
  // Tras el render: con la lista llena el selector estaba deshabilitado y no tomaría el foco.
  nextTick(() => picker.value?.focus())
}

function focusAfter(target: SoundUploadFocus | null) {
  if (target) document.getElementById(`${rowPrefix(target.id)}-${target.target}`)?.focus()
  else (listFull.value ? closeButton.value : picker.value)?.focus({ preventScroll: true })
}

async function submit(onlyId?: number) {
  if (busy.value || !canSubmit.value) return
  const { focus, uploaded, complete } = await submitItems(onlyId)
  if (uploaded.length) emit('uploaded', uploaded)
  if (complete) return close()
  await nextTick()
  focusAfter(focus)
}

onMounted(() => dialog.value?.showModal())

function close() {
  if (busy.value) return
  clear()
  dialog.value?.close()
  emit('close')
}
</script>

<template>
  <dialog ref="dialog" class="modal modal-bottom sm:modal-middle" :aria-labelledby="`${uid}-title`" @cancel.prevent="close">
    <!-- Ancho para una cuadrícula de tarjetas: 1 columna en teléfono, 2 desde `sm`, 3 desde `lg` (filas de 3, hasta 3×3 a la vista). -->
    <form class="modal-box flex max-h-[90dvh] w-full flex-col gap-4 sm:max-w-3xl lg:max-w-5xl" novalidate @submit.prevent="submit()">
      <header class="flex shrink-0 items-center gap-2">
        <h2 :id="`${uid}-title`" class="flex-1 text-lg font-semibold">{{ m.title }}</h2>
        <button type="button" class="btn btn-ghost btn-square" :aria-label="m.close" :disabled="busy" @click="close">
          <Icon name="lucide:x" class="size-5" aria-hidden="true" />
        </button>
      </header>

      <div class="flex shrink-0 flex-col gap-1">
        <label
          class="btn w-full focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary"
          :class="{ 'btn-disabled': busy || listFull }"
        >
          <Icon name="lucide:file-audio" class="size-5" aria-hidden="true" />
          {{ items.length ? m.add : m.pick }}
          <input
            ref="picker"
            type="file"
            class="sr-only"
            :accept="SOUND_ACCEPT"
            :disabled="busy || listFull"
            :aria-describedby="`${uid}-file-help`"
            multiple
            @change="pick"
          >
        </label>
        <p :id="`${uid}-file-help`" class="text-sm text-base-content/70">{{ m.fileHelp(SOUND_UPLOAD_BATCH_MAX) }}</p>
        <!-- Una vez para todas las tarjetas (más bajas, caben más filas); cada campo Categoría lo enlaza. -->
        <p :id="`${uid}-category-help`" class="text-sm text-base-content/70">{{ m.categoryHelp }}</p>
        <p v-if="notice" role="alert" class="text-sm text-error">{{ notice }}</p>
      </div>

      <datalist :id="`${uid}-categories`">
        <option v-for="category in categories" :key="category" :value="category" />
      </datalist>

      <ul
        v-if="items.length"
        role="list"
        :aria-label="m.files"
        class="-mx-1 grid min-h-0 grid-cols-1 content-start gap-3 overflow-y-auto px-1 pb-1 sm:grid-cols-2 lg:grid-cols-3"
      >
        <SoundUploadRow
          v-for="item in items"
          :key="item.id"
          :item="item"
          :id-prefix="rowPrefix(item.id)"
          :category-list="`${uid}-categories`"
          :category-help="`${uid}-category-help`"
          :busy="busy"
          @remove="remove(item.id)"
          @retry="submit(item.id)"
          @category-input="editCategory(item.id)"
        />
      </ul>

      <div class="flex shrink-0 flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <!-- Un solo botón (no dos con `v-if`): conserva el foco al pasar de «Cerrar» a «Cancelar subida» y de vuelta. -->
        <button ref="closeButton" type="button" class="btn" :disabled="canceling" @click="busy ? cancel() : close()">
          {{ canceling ? m.canceling : busy ? m.cancel : m.close }}
        </button>
        <button type="submit" class="btn btn-primary" :disabled="busy || !canSubmit">
          <span v-if="busy" class="loading loading-spinner motion-reduce:animate-none" aria-hidden="true" />
          <Icon v-else name="lucide:upload" class="size-4" aria-hidden="true" />
          {{ m.submit }}
        </button>
      </div>
    </form>
    <div class="modal-backdrop">
      <button type="button" tabindex="-1" aria-hidden="true" @click="close">Cerrar</button>
    </div>
  </dialog>
</template>
