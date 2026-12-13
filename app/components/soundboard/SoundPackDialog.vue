<script setup lang="ts">
// Diálogo de packs del panel de sonidos. Con `soundIds` («Agregar a pack» de la selección): agregar a un pack existente o
// crear uno nuevo con esos sonidos. Con `pack`: renombrarlo (solo su autor o un administrador). Se carga diferido
// (`LazySoundPackDialog`).
import { SOUND_PACK_MAX_SOUNDS } from '#shared/constants/soundboard'
import type { SoundPack } from '#shared/types/api'
import { soundPackSchema } from '~/utils/form-schemas'

const props = withDefaults(defineProps<{ soundIds?: readonly string[], pack?: SoundPack | null }>(), { soundIds: () => [], pack: null })
const emit = defineEmits<{ close: [], done: [pack: SoundPack] }>()

const m = messages.soundboard.packs
const packs = useSoundPacks()
const dialog = useTemplateRef<HTMLDialogElement>('dialog')
const uid = useId()
const saving = ref(false)
const renaming = computed(() => !!props.pack)
/**
 * La selección no cabe en una petición (el panel admite 300 sonidos y un pack 100): se dice antes de enviar nada y las
 * acciones de agregar quedan sin efecto hasta que la persona reduzca la selección.
 */
const tooMany = computed(() => !renaming.value && props.soundIds.length > SOUND_PACK_MAX_SOUNDS)

const { r$ } = useFormSchema({ name: props.pack?.name ?? '' }, soundPackSchema)
const nameError = computed(() => r$.$errors.name[0] ?? '')
const heading = computed(() => (renaming.value ? m.renameTitle : m.dialogTitle(props.soundIds.length)))

async function finish(pack: SoundPack | null) {
  saving.value = false
  if (!pack) return
  emit('done', pack)
  close()
}

async function addTo(pack: SoundPack) {
  if (saving.value || tooMany.value) return
  saving.value = true
  await finish(await packs.addSounds(pack, props.soundIds))
}

async function submit() {
  if (saving.value || tooMany.value) return
  const { valid, data } = await r$.$validate()
  if (!valid) {
    await nextTick()
    dialog.value?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
    return
  }
  saving.value = true
  const name = data.name.trim()
  await finish(props.pack ? await packs.rename(props.pack, name) : await packs.create(name, props.soundIds))
}

onMounted(() => {
  dialog.value?.showModal()
})

function close() {
  if (saving.value) return
  dialog.value?.close()
  emit('close')
}
</script>

<template>
  <dialog ref="dialog" class="modal modal-bottom sm:modal-middle" :aria-labelledby="`${uid}-title`" @cancel.prevent="close">
    <div class="modal-box flex max-h-[90dvh] flex-col gap-4 sm:max-w-lg">
      <header class="flex items-start gap-2">
        <h2 :id="`${uid}-title`" class="flex-1 break-words text-lg font-semibold">{{ heading }}</h2>
        <button type="button" class="btn btn-ghost btn-square" aria-label="Cerrar" :disabled="saving" @click="close">
          <Icon name="lucide:x" class="size-5" aria-hidden="true" />
        </button>
      </header>

      <p v-if="tooMany" :id="`${uid}-too-many`" role="alert" class="alert alert-warning alert-soft">
        <Icon name="lucide:triangle-alert" class="size-5 shrink-0" aria-hidden="true" />
        <span>{{ m.tooMany(soundIds.length, SOUND_PACK_MAX_SOUNDS) }}</span>
      </p>

      <div class="-mx-1 flex min-h-0 flex-col gap-4 overflow-y-auto px-1 pb-1">
        <section v-if="!renaming" class="flex flex-col gap-2" :aria-labelledby="`${uid}-existing`">
          <h3 :id="`${uid}-existing`" class="text-sm font-medium">{{ m.existing }}</h3>
          <SkeletonList v-if="!packs.data.value && packs.pending.value" :rows="2" />
          <ErrorState v-else-if="packs.error.value && !packs.data.value" :message="messages.soundboard.loadPacks" @retry="packs.refresh()" />
          <p v-else-if="packs.packs.value.length === 0" class="text-sm text-base-content/70">{{ m.empty }}</p>
          <ul v-else class="flex flex-col gap-2">
            <li v-for="pack in packs.packs.value" :key="pack.id">
              <button
                type="button"
                class="btn h-auto min-h-11 w-full justify-start py-2"
                :disabled="saving || tooMany"
                :aria-describedby="tooMany ? `${uid}-too-many` : undefined"
                @click="addTo(pack)"
              >
                <Icon name="lucide:package" class="size-5 shrink-0" aria-hidden="true" />
                <span class="min-w-0 flex-1 break-words text-left">{{ pack.name }}</span>
                <span class="shrink-0 text-sm font-normal text-base-content/70">{{ messages.soundboard.count(pack.itemCount) }}</span>
              </button>
            </li>
          </ul>
        </section>

        <form class="flex flex-col gap-2" novalidate @submit.prevent="submit">
          <h3 v-if="!renaming" class="text-sm font-medium">{{ m.newPack }}</h3>
          <label :for="`${uid}-name`" class="text-sm font-medium" :class="{ 'sr-only': !renaming }">{{ m.newName }}</label>
          <input
            :id="`${uid}-name`"
            v-model="r$.$value.name"
            type="text"
            class="input w-full"
            :class="{ 'input-error': nameError }"
            :placeholder="m.newName"
            autocomplete="off"
            :disabled="saving"
            :aria-invalid="nameError ? 'true' : undefined"
            :aria-describedby="nameError ? `${uid}-name-error` : undefined"
            @blur="r$.name?.$touch()"
          >
          <p v-if="nameError" :id="`${uid}-name-error`" class="text-sm text-error">{{ nameError }}</p>
          <div class="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" class="btn" :disabled="saving" @click="close">Cancelar</button>
            <button type="submit" class="btn btn-primary" :disabled="saving || tooMany" :aria-describedby="tooMany ? `${uid}-too-many` : undefined">
              <span v-if="saving" class="loading loading-spinner motion-reduce:animate-none" aria-hidden="true" />
              {{ renaming ? m.rename : m.create }}
            </button>
          </div>
        </form>
      </div>
    </div>
    <div class="modal-backdrop">
      <button type="button" tabindex="-1" aria-hidden="true" @click="close">Cerrar</button>
    </div>
  </dialog>
</template>
