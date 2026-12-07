<script setup lang="ts">
// Página de un sonido (`/soundboard/<id>`; el id del sonido es la dirección): su reproductor, que transmite el audio sin
// bajarlo entero, sus datos y las acciones «Volver», «Descargar», «Agregar a un pack» y «Reproducir en segundo plano». La
// reproducción es del reproductor de toda la app (`useLongPlayer`): sigue al salir de aquí y la bandeja la muestra en las
// demás páginas. Cuatro estados: cargando, error con reintento, «ya no está» (también para un id que no es UUID) y el
// contenido.
import { formatSoundTime } from '#shared/validation/soundboard'

definePageMeta({ layout: 'dashboard', access: 'private', roles: ['editor', 'admin'] })

const m = messages.soundboard
const d = m.detail
const route = useRoute()
const id = computed(() => String(route.params.id ?? ''))
const { data: sound, pending, error, refresh, notFound } = useSoundDetail(id)
const player = useLongPlayer()
const toast = useToast()

useHead({ title: () => `${sound.value?.name ?? m.title} · Cloudy` })

const author = computed(() => (sound.value?.author.active ? sound.value.author.name : messages.youtube.inactiveUser))
const downloadUrl = computed(() => (sound.value ? `/api/files/${sound.value.fileId}/content?download=1` : ''))
const packOpen = ref(false)

/** Suena (o sigue sonando) y vuelve al panel, donde la bandeja lo muestra. */
async function playInBackground() {
  const current = sound.value
  if (!current) return
  if (!player.isCurrent(current.id)) player.open(current, { autoplay: true })
  else if (player.status.value !== 'playing' && player.status.value !== 'loading') player.play()
  toast.success(m.longPlayer.background)
  await navigateTo('/soundboard')
}
</script>

<template>
  <div class="flex flex-col gap-5">
    <NuxtLink to="/soundboard" class="btn btn-ghost -ml-2 self-start">
      <Icon name="lucide:arrow-left" class="size-5" aria-hidden="true" />
      {{ m.title }}
    </NuxtLink>

    <EmptyState v-if="notFound" icon="lucide:audio-lines" :title="d.notFound" :description="d.notFoundHelp">
      <NuxtLink to="/soundboard" class="btn btn-primary">{{ d.backToBoard }}</NuxtLink>
    </EmptyState>
    <SkeletonList v-else-if="!sound && pending" :rows="3" />
    <ErrorState v-else-if="!sound" :message="d.load" @retry="refresh()" />
    <template v-else>
      <header class="flex flex-col gap-1">
        <h1 class="break-words text-2xl font-semibold">{{ sound.name }}</h1>
        <p class="text-base-content/70">{{ sound.category }} · {{ formatSoundTime(sound.durationMs, 'ceil') }}</p>
      </header>

      <div class="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <SoundLongPlayer :sound="sound" />

        <div class="flex flex-col gap-5">
          <section class="card border border-base-300 bg-base-100 p-4" aria-labelledby="sound-details">
            <h2 id="sound-details" class="mb-3 text-lg font-semibold">{{ d.details }}</h2>
            <dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
              <dt class="text-base-content/70">{{ d.category }}</dt>
              <dd class="break-words">{{ sound.category }}</dd>
              <dt class="text-base-content/70">{{ d.duration }}</dt>
              <dd class="tabular-nums">{{ formatSoundTime(sound.durationMs, 'ceil') }}</dd>
              <dt class="text-base-content/70">{{ d.format }}</dt>
              <dd>{{ sound.extension.toUpperCase() }} <span class="text-base-content/70">({{ sound.mimeType }})</span></dd>
              <dt class="text-base-content/70">{{ d.size }}</dt>
              <dd class="tabular-nums">{{ formatBytes(sound.sizeBytes) }}</dd>
              <dt class="text-base-content/70">{{ d.uploadedBy }}</dt>
              <dd class="break-words">{{ author }}</dd>
              <dt class="text-base-content/70">{{ d.uploadedAt }}</dt>
              <dd><LocalTime :iso="sound.createdAt" /></dd>
            </dl>
          </section>

          <section class="card border border-base-300 bg-base-100 p-4" aria-labelledby="sound-actions">
            <h2 id="sound-actions" class="mb-3 text-lg font-semibold">{{ d.actions }}</h2>
            <!-- Dos columnas donde caben sin partir las etiquetas; desde `lg` la columna es angosta hasta `2xl`. -->
            <div class="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1 2xl:grid-cols-2">
              <NuxtLink to="/soundboard" class="btn">
                <Icon name="lucide:arrow-left" class="size-5" aria-hidden="true" />
                {{ d.back }}
              </NuxtLink>
              <a :href="downloadUrl" class="btn" download>
                <Icon name="lucide:download" class="size-5" aria-hidden="true" />
                {{ d.download }}
              </a>
              <button type="button" class="btn" @click="packOpen = true">
                <Icon name="lucide:package-plus" class="size-5" aria-hidden="true" />
                {{ d.addToPack }}
              </button>
              <button type="button" class="btn btn-primary" @click="playInBackground">
                <Icon name="lucide:headphones" class="size-5" aria-hidden="true" />
                {{ d.background }}
              </button>
            </div>
          </section>
        </div>
      </div>

      <LazySoundPackDialog v-if="packOpen" :sound-ids="[sound.id]" @close="packOpen = false" />
    </template>
  </div>
</template>
