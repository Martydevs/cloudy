<script setup lang="ts">
// Una fila del lote de «Subir sonidos»: muestra el audio, su revisión, progreso y resultado, y edita nombre y categoría.
// El estado y la subida viven en `useSoundBatchUpload`; el formulario (Regle) trabaja sobre `item.fields`, el mismo objeto
// que el lote envía, y muestra los errores cada vez que el lote revisa la fila (`item.attempt`).
import type { SoundUploadItem } from '~/composables/useSoundBatchUpload'
import { formatSoundTime } from '#shared/validation/soundboard'
import { soundUploadSchema } from '~/utils/form-schemas'

const props = defineProps<{
  item: SoundUploadItem
  /** Prefijo de los ids de la fila: el diálogo lo usa para mover el foco a un campo o un mensaje. */
  idPrefix: string
  categoryList: string
  /** Id de la ayuda de categoría, que el diálogo muestra una sola vez para todas las tarjetas. */
  categoryHelp: string
  busy: boolean
}>()
const emit = defineEmits<{ remove: [], retry: [], categoryInput: [] }>()

const m = messages.soundboard.uploadDialog
const id = (part: string) => `${props.idPrefix}-${part}`
// `item.fields` es el estado compartido con el lote (ver arriba): Regle lo edita en su lugar.
const { r$ } = useFormSchema(props.item.fields, soundUploadSchema)
const fieldError = (name: 'name' | 'category') => r$.$errors[name][0] ?? ''
watch(() => props.item.attempt, () => r$.$validate())

/** Leyendo el audio o guardando el sonido: no hay porcentaje, solo un indicador circular. */
const working = computed(() => props.item.stage === 'measuring' || props.item.stage === 'saving')

const stageText = computed(() => {
  const { stage, progress } = props.item
  if (stage === 'measuring') return m.measuring
  if (stage === 'uploading') return m.uploading(progress)
  if (stage === 'saving') return m.saving
  if (stage === 'done') return m.done
  return ''
})
</script>

<template>
  <!-- Guardada: borde primario (el estado también se dice en texto, «Agregado al panel»). -->
  <li
    class="flex min-w-0 flex-col rounded-box border p-3"
    :class="item.stage === 'done' ? 'border-primary' : 'border-base-300'"
    :data-done="item.stage === 'done' || undefined"
  >
    <!-- Cabecera de alto fijo para que los campos de las tarjetas de una fila queden alineados: el nombre en una línea
         (completo en `title` y en el nombre del botón Quitar), los datos siempre presentes y el botón siempre ocupa su sitio. -->
    <div data-card-header class="flex min-w-0 items-start gap-2">
      <div class="min-w-0 flex-1">
        <p :id="id('file')" class="truncate text-sm font-semibold" :title="item.fileName">{{ item.fileName }}</p>
        <p class="truncate text-sm text-base-content/70">
          <template v-if="item.durationMs !== null">{{ formatSoundTime(item.durationMs, 'ceil') }} · </template>{{ formatBytes(item.size) }}
        </p>
      </div>
      <button
        type="button"
        class="btn btn-ghost btn-square"
        :class="{ invisible: item.stage === 'done' }"
        :aria-label="m.remove(item.fileName)"
        :disabled="busy || item.stage === 'done'"
        @click="emit('remove')"
      >
        <Icon name="lucide:x" class="size-5" aria-hidden="true" />
      </button>
    </div>

    <fieldset class="mt-2 flex min-w-0 flex-col gap-2" :aria-labelledby="id('file')" :disabled="busy || item.stage === 'done'">
      <div class="flex flex-col gap-1">
        <label :for="id('name')" class="text-sm font-medium">{{ m.name }}</label>
        <input
          :id="id('name')"
          v-model="r$.$value.name"
          type="text"
          class="input w-full"
          :class="{ 'input-error': fieldError('name') }"
          :placeholder="m.namePlaceholder"
          maxlength="80"
          autocomplete="off"
          :aria-invalid="fieldError('name') ? 'true' : undefined"
          :aria-describedby="fieldError('name') ? id('name-error') : undefined"
          @blur="r$.name?.$touch()"
        >
        <p v-if="fieldError('name')" :id="id('name-error')" class="text-sm text-error">{{ fieldError('name') }}</p>
      </div>

      <div class="flex flex-col gap-1">
        <label :for="id('category')" class="text-sm font-medium">{{ m.category }}</label>
        <input
          :id="id('category')"
          v-model="r$.$value.category"
          type="text"
          class="input w-full"
          :class="{ 'input-error': fieldError('category') }"
          :placeholder="m.categoryPlaceholder"
          :list="categoryList"
          @input="emit('categoryInput')"
          maxlength="60"
          autocomplete="off"
          :aria-invalid="fieldError('category') ? 'true' : undefined"
          :aria-describedby="`${categoryHelp}${fieldError('category') ? ` ${id('category-error')}` : ''}`"
          @blur="r$.category?.$touch()"
        >
        <p v-if="fieldError('category')" :id="id('category-error')" class="text-sm text-error">{{ fieldError('category') }}</p>
      </div>
    </fieldset>

    <p v-if="item.fileError" :id="id('file-error')" role="alert" tabindex="-1" class="mt-2 text-sm text-error">{{ item.fileError }}</p>
    <p v-if="item.problem" :id="id('problem')" role="alert" tabindex="-1" data-submit-error class="mt-2 text-sm text-error">
      {{ item.problem }}
    </p>
    <!-- La pista (sombra interior del mismo grosor) mantiene visible el anillo en 0 %: daisyUI solo dibuja el arco. -->
    <!-- Última línea de la tarjeta: el estado a la izquierda y, mientras trabaja, el indicador circular abajo a la derecha. -->
    <!-- `mt-auto`: en la cuadrícula las tarjetas de una fila miden lo mismo y esta línea queda siempre abajo. -->
    <div class="mt-auto flex min-w-0 items-center gap-2" :class="{ 'pt-2': stageText }">
      <p :id="id('status')" role="status" tabindex="-1" class="min-w-0 flex-1 text-sm text-base-content/70">
        {{ stageText }}
      </p>
      <div
        v-if="item.stage === 'uploading'"
        data-indicator="progress"
        class="radial-progress shrink-0 text-[0.625rem] font-semibold text-primary [box-shadow:inset_0_0_0_3px_var(--color-base-300)]"
        :style="{ '--value': item.progress, '--size': '2.5rem', '--thickness': '3px' }"
        role="progressbar"
        :aria-valuenow="item.progress"
        aria-valuemin="0"
        aria-valuemax="100"
        :aria-label="m.progress(item.fileName)"
      >
        {{ item.progress }}%
      </div>
      <span
        v-else-if="working"
        data-indicator="spinner"
        class="loading loading-spinner shrink-0 text-primary motion-reduce:animate-none"
        aria-hidden="true"
      />
    </div>
    <button
      v-if="item.stage === 'failed'"
      type="button"
      class="btn btn-soft mt-2"
      :aria-label="m.retryFile(item.fileName)"
      :disabled="busy"
      @click="emit('retry')"
    >
      <Icon name="lucide:rotate-cw" class="size-4" aria-hidden="true" />
      {{ m.retry }}
    </button>
  </li>
</template>
