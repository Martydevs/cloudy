<script setup lang="ts">
// Detalle de un día de trabajo: solo lectura para todo el equipo; quien administra además edita y elimina. Cada turno
// (rango de hora) tiene su estado: lo inicia y lo finaliza (con una foto de evidencia, `WorkSlotEvidence`) solo quien está
// asignado al día, también si administra (`canSetWorkDayStatus`; el servidor lo vuelve a comprobar).
// El material llega resuelto (nombres actuales) y enlaza a su página. Se carga diferido (`LazyWorkDayDetailDialog`).
// Título y auditorio son texto plano.
import { WORK_DAY_STATUS_LABELS } from '#shared/constants/calendar'
import { canSetWorkDayStatus } from '#shared/permissions'
import type { WorkDayDetail, WorkDayMaterial, WorkDaySlot } from '#shared/types/api'

const props = withDefaults(defineProps<{ dayId: string, canManage?: boolean }>(), { canManage: false })
const emit = defineEmits<{ close: [], edit: [day: WorkDayDetail] }>()

const m = messages.calendar
const calendar = useWorkCalendar()
const dialog = useTemplateRef<HTMLDialogElement>('dialog')
const titleId = useId()
const busy = ref(false)
/** Fotos sin miniatura (o que falló al cargar): se muestra el icono. */
const noThumb = ref<string[]>([])

const url = computed(() => `/api/calendario/${props.dayId}`)
const { data: day, pending, error, refresh } = useApiFetch<WorkDayDetail>(url, { server: false, key: `work-day-${props.dayId}` })
const gone = computed(() => error.value?.statusCode === 404)

const { profile } = useMe()
const canStatus = computed(() => !!day.value && canSetWorkDayStatus(profile.value?.role, profile.value?.userId, day.value.members))

const MATERIAL: Record<WorkDayMaterial['type'], { icon: string, label: string, noun: [string, string] }> = {
  song_collection: { icon: 'lucide:music', label: 'Colección de canciones', noun: ['canción', 'canciones'] },
  youtube_playlist: { icon: 'lucide:circle-play', label: 'Lista de YouTube', noun: ['video', 'videos'] },
  folder: { icon: 'lucide:folder', label: 'Carpeta', noun: ['elemento', 'elementos'] },
  sound_collection: { icon: 'lucide:audio-lines', label: 'Pack de sonidos', noun: ['sonido', 'sonidos'] },
}

/** Canciones y videos tienen su página; los sonidos de un pack se escuchan en el soundboard (`null`: solo el nombre). */
function itemLink(material: WorkDayMaterial, id: string): string | null {
  if (material.type === 'song_collection') return `/canciones/${id}`
  if (material.type === 'youtube_playlist') return `/youtube/${id}`
  return null
}

/** El turno que se está finalizando (panel de la foto abierto). */
const finishingId = ref<string | null>(null)
/** La foto se está subiendo: el diálogo no se cierra a medias. */
const uploading = ref(false)

async function startSlot(slot: WorkDaySlot) {
  if (!day.value) return
  busy.value = true
  await calendar.setSlotStatus(day.value, slot, 'in_progress')
  await refresh()
  busy.value = false
}

async function finished() {
  finishingId.value = null
  await refresh()
}

async function remove() {
  if (!day.value) return
  busy.value = true
  const removed = await calendar.remove(day.value)
  busy.value = false
  if (removed) close()
}

onMounted(() => {
  dialog.value?.showModal()
})

function close() {
  if (uploading.value) return
  dialog.value?.close()
  emit('close')
}
</script>

<template>
  <dialog ref="dialog" class="modal modal-bottom sm:modal-middle" :aria-labelledby="titleId" @cancel.prevent="close">
    <div class="modal-box flex max-h-[90dvh] flex-col gap-4 sm:max-w-2xl">
      <header class="flex items-start gap-2">
        <h2 :id="titleId" class="flex-1 break-words text-lg font-semibold">{{ day?.title ?? 'Día de trabajo' }}</h2>
        <button type="button" class="btn btn-ghost btn-square" aria-label="Cerrar" @click="close">
          <Icon name="lucide:x" class="size-5" aria-hidden="true" />
        </button>
      </header>

      <div class="-mx-1 flex min-h-0 flex-col gap-4 overflow-y-auto px-1 pb-1">
        <SkeletonList v-if="!day && pending" :rows="3" />
        <EmptyState v-else-if="gone && !day" icon="lucide:calendar-x" :title="m.gone" />
        <ErrorState v-else-if="error && !day" :message="m.load.day" @retry="refresh()" />
        <template v-else-if="day">
          <WorkDayBadges :kind="day.kind" :status="day.status" />
          <p v-if="!canStatus" class="text-sm text-base-content/70">{{ m.statusOnlyAssigned }}</p>

          <dl class="grid gap-3 sm:grid-cols-2">
            <div>
              <dt class="text-sm text-base-content/70">Fecha</dt>
              <dd class="font-medium first-letter:uppercase">{{ formatWorkDate(day.date, true) }}</dd>
            </div>
            <div>
              <dt class="text-sm text-base-content/70">Auditorio</dt>
              <dd class="break-words font-medium">{{ day.auditorium }}</dd>
            </div>
          </dl>

          <section class="flex flex-col gap-2">
            <h3 class="font-semibold">Turnos</h3>
            <ul class="flex flex-col gap-3" aria-label="Turnos del día">
              <li v-for="slot in day.slots" :key="slot.id" class="flex flex-col gap-3 rounded-box border border-base-300 p-3">
                <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <span class="font-medium">{{ formatSlot(slot) }}</span>
                  <span class="badge" :class="WORK_DAY_STATUS_BADGE[slot.status]">
                    <Icon :name="WORK_DAY_STATUS_ICON[slot.status]" class="size-3.5" aria-hidden="true" />
                    {{ WORK_DAY_STATUS_LABELS[slot.status] }}
                  </span>
                  <span class="flex-1" />
                  <template v-if="canStatus && finishingId !== slot.id">
                    <button
                      v-if="slot.status === 'not_started'"
                      type="button"
                      class="btn w-full sm:w-auto"
                      :disabled="busy"
                      :aria-label="`Iniciar el turno ${formatSlot(slot)}`"
                      @click="startSlot(slot)"
                    >
                      <Icon name="lucide:play" class="size-4" aria-hidden="true" />
                      Iniciar
                    </button>
                    <button
                      v-else-if="slot.status === 'in_progress'"
                      type="button"
                      class="btn btn-primary w-full sm:w-auto"
                      :disabled="busy || finishingId !== null"
                      :aria-label="`Finalizar el turno ${formatSlot(slot)}`"
                      @click="finishingId = slot.id"
                    >
                      <Icon name="lucide:camera" class="size-4" aria-hidden="true" />
                      Finalizar turno
                    </button>
                  </template>
                </div>
                <template v-if="slot.status === 'finished'">
                  <!-- Enlace con la miniatura en una caja fija: que cargue (o no exista) no mueve nada. -->
                  <a
                    v-if="slot.evidence"
                    :href="`/api/files/${slot.evidence.fileId}/content`"
                    target="_blank"
                    rel="noopener"
                    class="link link-hover flex min-h-11 items-center gap-3"
                    :aria-label="m.evidence.viewOf(formatSlot(slot))"
                  >
                    <span class="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-field border border-base-300 bg-base-200">
                      <img
                        v-if="!noThumb.includes(slot.evidence.fileId)"
                        :src="`/api/files/${slot.evidence.fileId}/thumbnail`"
                        alt=""
                        loading="lazy"
                        class="size-full object-cover"
                        @error="noThumb.push(slot.evidence.fileId)"
                      >
                      <Icon v-else name="lucide:image" class="size-6 text-base-content/50" aria-hidden="true" />
                    </span>
                    {{ m.evidence.view }}
                  </a>
                  <p v-else class="text-sm text-base-content/70">{{ slot.endedAt ? m.evidence.unavailable : m.evidence.legacy }}</p>
                </template>
                <LazyWorkSlotEvidence
                  v-if="finishingId === slot.id"
                  :day-id="day.id"
                  :slot="slot"
                  @busy="value => (uploading = value)"
                  @cancel="finishingId = null"
                  @done="finished"
                />
              </li>
            </ul>
          </section>

          <section class="flex flex-col gap-2">
            <h3 class="font-semibold">Miembros</h3>
            <p v-if="day.members.length === 0" class="text-base-content/70">{{ m.noMembers }}</p>
            <ul v-else class="flex flex-wrap gap-2" aria-label="Miembros asignados">
              <li v-for="member in day.members" :key="member.userId" class="badge badge-ghost" :class="{ 'italic text-base-content/70': !member.active }">
                {{ member.active ? member.name : m.inactiveMember }}
              </li>
            </ul>
          </section>

          <section class="flex flex-col gap-2">
            <h3 class="font-semibold">Material</h3>
            <p v-if="day.materials.length === 0" class="text-base-content/70">{{ m.noMaterial }}</p>
            <ul v-else class="flex flex-col gap-3" aria-label="Material adjunto">
              <li v-for="material in day.materials" :key="`${material.type}-${material.refId}`" class="flex flex-col gap-2 rounded-box border border-base-300 p-3">
                <div class="flex items-start gap-2">
                  <Icon :name="MATERIAL[material.type].icon" class="mt-0.5 size-5 shrink-0" aria-hidden="true" />
                  <div class="flex min-w-0 flex-1 flex-col">
                    <span class="break-words font-medium">{{ material.name }}</span>
                    <span class="text-sm text-base-content/70">
                      {{ MATERIAL[material.type].label }} · {{ pluralize(material.itemCount, ...MATERIAL[material.type].noun) }}
                    </span>
                  </div>
                  <NuxtLink v-if="material.type === 'folder'" :to="`/archivos/${material.refId}`" class="btn" :aria-label="`Abrir la carpeta ${material.name}`" @click="close">
                    <Icon name="lucide:folder-open" class="size-4" aria-hidden="true" />
                    Abrir
                  </NuxtLink>
                </div>
                <NuxtLink
                  v-if="material.type === 'sound_collection'"
                  :to="{ path: '/soundboard', query: { pack: material.refId } }"
                  class="btn w-full sm:w-auto sm:self-start"
                  :aria-label="`Abrir ${material.name} en el soundboard`"
                  @click="close"
                >
                  <Icon name="lucide:audio-lines" class="size-4" aria-hidden="true" />
                  Abrir en el soundboard
                </NuxtLink>
                <ul v-if="material.items.length > 0" class="flex flex-col" :aria-label="`Contenido de ${material.name}`">
                  <li v-for="item in material.items" :key="item.id">
                    <NuxtLink v-if="itemLink(material, item.id)" :to="itemLink(material, item.id)!" class="link link-hover flex min-h-11 items-center break-words" @click="close">
                      {{ item.title }}
                    </NuxtLink>
                    <span v-else class="flex min-h-8 items-center break-words">{{ item.title }}</span>
                  </li>
                </ul>
                <p v-if="material.itemCount > material.items.length && material.type !== 'folder'" class="text-sm text-base-content/70">
                  Se muestran los primeros {{ material.items.length }}.
                </p>
              </li>
            </ul>
          </section>

          <p class="text-sm text-base-content/70">
            Agendado por {{ day.createdBy.active ? day.createdBy.name : m.inactiveMember }}
          </p>

          <div v-if="canManage" class="flex flex-col gap-3 border-t border-base-300 pt-4 sm:flex-row sm:justify-end">
            <button v-if="canManage" type="button" class="btn" :disabled="busy" @click="emit('edit', day)">
              <Icon name="lucide:pencil" class="size-4" aria-hidden="true" />
              Editar
            </button>
            <button v-if="canManage" type="button" class="btn btn-error btn-soft" :disabled="busy" @click="remove">
              <Icon name="lucide:trash-2" class="size-4" aria-hidden="true" />
              Eliminar
            </button>
          </div>
        </template>
      </div>
    </div>
    <div class="modal-backdrop">
      <button type="button" tabindex="-1" aria-hidden="true" @click="close">Cerrar</button>
    </div>
  </dialog>
</template>
