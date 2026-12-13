<script setup lang="ts">
import type { FileItem } from '#shared/types/api'

const props = defineProps<{ file: FileItem }>()

// El contenido se sirve con una redirección a una URL firmada; audio y video piden rangos al bucket.
const src = computed(() => `/api/files/${props.file.id}/content`)
const isPdf = computed(() => props.file.extension === 'pdf')
// Solo Safari decodifica HEIC. Las nuevas se suben ya convertidas a JPEG; una HEIC antigua muestra su copia JPEG de
// vista previa si la tiene y, si no, cae al recuadro de descarga.
const isHeic = computed(() => props.file.extension === 'heic')
const imageSrc = computed(() => (isHeic.value ? `/api/files/${props.file.id}/preview` : src.value))
const failed = ref(false)
// Audio y video suenan en el reproductor de toda la app (`useLongPlayer`): siguen al salir de la página y la bandeja los
// muestra; al volver, esta vista previa muestra lo que sigue sonando, sin empezar de nuevo.
const track = computed(() => fileTrack(props.file))
</script>

<template>
  <div class="flex min-h-48 items-center justify-center overflow-hidden rounded-box border border-base-300 bg-base-200">
    <!-- Caja de proporción fija (CLS): la altura no depende de la imagen, que se ajusta dentro. -->
    <img
      v-if="file.category === 'image' && (!isHeic || file.hasPreview) && !failed"
      :src="imageSrc"
      :alt="file.name"
      class="aspect-[4/3] max-h-[70dvh] w-full object-contain"
      decoding="async"
      @error="failed = true"
    >
    <div v-else-if="file.category === 'audio'" class="w-full max-w-xl p-3 sm:p-4">
      <SoundLongPlayer :sound="track" class="w-full" />
    </div>
    <DriveVideoPlayer v-else-if="file.category === 'video'" :file="file" />
    <iframe
      v-else-if="isPdf"
      :src="src"
      :title="`Vista previa de ${file.name}`"
      class="h-[70dvh] w-full"
      loading="lazy"
    />
    <div v-else class="flex flex-col items-center gap-3 p-8 text-center">
      <Icon :name="fileIcon(file.category)" class="size-16 text-base-content/60" aria-hidden="true" />
      <p class="text-base-content/70">Este formato no tiene vista previa.</p>
      <a :href="`${src}?download=1`" class="btn btn-primary" download>
        <Icon name="lucide:download" class="size-4" aria-hidden="true" />
        Descargar
      </a>
    </div>
  </div>
</template>
