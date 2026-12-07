<script setup lang="ts">
import { SOUND_ACCEPT } from '#shared/constants/soundboard'
import type { Sound } from '#shared/types/api'
import type { ComponentPublicInstance } from 'vue'
import SoundUploadRow from './SoundUploadRow.vue'

type UploadRow = InstanceType<typeof SoundUploadRow>

defineProps<{ categories: readonly string[] }>()
const emit = defineEmits<{ close: [], uploaded: [sound: Sound] }>()

const m = messages.soundboard.uploadDialog
const dialog = useTemplateRef<HTMLDialogElement>('dialog')
const picker = useTemplateRef<HTMLInputElement>('picker')
const rowViews = shallowReactive(new Map<number, UploadRow>())
const uid = useId()
const rows = ref<{ id: number, file: File }[]>([])
const busy = ref(false)
let nextRowId = 0

const canSubmit = computed(() => rows.value.some(({ id }) => rowViews.get(id)?.canSubmit))

function setRowView(id: number, view: Element | ComponentPublicInstance | null) {
  if (view) rowViews.set(id, view as UploadRow)
  else rowViews.delete(id)
}

function pick(event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files ?? [])
  input.value = ''
  if (busy.value) return
  for (const file of files) rows.value.push({ id: nextRowId++, file })
}

function remove(id: number) {
  if (busy.value) return
  rows.value = rows.value.filter(row => row.id !== id)
  picker.value?.focus()
}

async function submit(onlyId?: number) {
  if (busy.value) return
  const queue = rows.value.flatMap(({ id }) => {
    const row = rowViews.get(id)
    return row?.canSubmit && (onlyId === undefined || id === onlyId) ? [row] : []
  })
  if (!queue.length) return

  busy.value = true
  let firstInvalid: UploadRow | undefined
  let firstFailed: UploadRow | undefined
  try {
    for (const row of queue) {
      const result = await row.submit()
      if (result === 'invalid') firstInvalid ??= row
      if (result === 'failed') firstFailed ??= row
    }
  }
  finally {
    busy.value = false
    await nextTick()
    if (firstInvalid) firstInvalid.focusInvalid()
    else if (firstFailed) firstFailed.focusResult()
    else if (onlyId !== undefined) queue[0]?.focusResult()
    else picker.value?.focus({ preventScroll: true })
  }
}

onMounted(() => dialog.value?.showModal())

function close() {
  if (busy.value) return
  rows.value = []
  dialog.value?.close()
  emit('close')
}
</script>

<template>
  <dialog ref="dialog" class="modal modal-bottom sm:modal-middle" :aria-labelledby="`${uid}-title`" @cancel.prevent="close">
    <form class="modal-box flex max-h-[90dvh] flex-col gap-4 sm:max-w-lg" novalidate @submit.prevent="submit()">
      <header class="flex shrink-0 items-center gap-2">
        <h2 :id="`${uid}-title`" class="flex-1 text-lg font-semibold">{{ m.title }}</h2>
        <button type="button" class="btn btn-ghost btn-square" :aria-label="m.close" :disabled="busy" @click="close">
          <Icon name="lucide:x" class="size-5" aria-hidden="true" />
        </button>
      </header>

      <div class="flex shrink-0 flex-col gap-1">
        <label
          class="btn w-full focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary"
          :class="{ 'btn-disabled': busy }"
        >
          <Icon name="lucide:file-audio" class="size-5" aria-hidden="true" />
          {{ rows.length ? m.add : m.pick }}
          <input
            ref="picker"
            type="file"
            class="sr-only"
            :accept="SOUND_ACCEPT"
            :disabled="busy"
            :aria-describedby="`${uid}-file-help`"
            multiple
            @change="pick"
          >
        </label>
        <p :id="`${uid}-file-help`" class="text-sm text-base-content/70">{{ m.fileHelp }}</p>
      </div>

      <datalist :id="`${uid}-categories`">
        <option v-for="category in categories" :key="category" :value="category" />
      </datalist>

      <ul
        v-if="rows.length"
        role="list"
        :aria-label="m.files"
        class="-mx-1 flex min-h-0 flex-col gap-3 overflow-y-auto px-1 pb-1"
      >
        <SoundUploadRow
          v-for="row in rows"
          :key="row.id"
          :ref="view => setRowView(row.id, view)"
          :file="row.file"
          :category-list="`${uid}-categories`"
          :busy="busy"
          @remove="remove(row.id)"
          @retry="submit(row.id)"
          @uploaded="emit('uploaded', $event)"
        />
      </ul>

      <div class="flex shrink-0 flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" class="btn" :disabled="busy" @click="close">{{ m.close }}</button>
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
