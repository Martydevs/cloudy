<script setup lang="ts">
// Paisaje decorativo de las páginas de acceso (solo desde `lg`). Los archivos se importan para que Vite les ponga huella
// (caché inmutable) y la precarga use las mismas URL que el `<picture>`. Se regeneran con `sharp` (ver AGENTS.md).
import avif960 from '~/assets/img/auth/sunset-960.avif'
import avif1440 from '~/assets/img/auth/sunset-1440.avif'
import webp960 from '~/assets/img/auth/sunset-960.webp'
import webp1440 from '~/assets/img/auth/sunset-1440.webp'

/** Mismo punto de corte que `lg` (64 rem): por debajo no coincide ninguna fuente y no se descarga nada. */
const MEDIA = '(min-width: 64rem)'
// Con `object-cover` en una celda de alto completo, el ancho pintado lo decide casi siempre el alto (imagen ≈ 4:3).
const SIZES = 'max(70vw, 134vh)'
const avifSet = `${avif960} 960w, ${avif1440} 1440w`
const webpSet = `${webp960} 960w, ${webp1440} 1440w`
// GIF transparente de 1×1: es lo que elige el navegador cuando ninguna fuente coincide (teléfonos y tabletas).
const EMPTY = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'

// Es el LCP en escritorio: se precarga solo cuando coincide el mismo `media`.
useHead({
  link: [{
    key: 'auth-hero',
    rel: 'preload',
    as: 'image',
    type: 'image/avif',
    media: MEDIA,
    imagesrcset: avifSet,
    imagesizes: SIZES,
    fetchpriority: 'high',
  }],
})
</script>

<template>
  <div aria-hidden="true" class="overflow-hidden bg-primary/40" data-auth-hero>
    <picture>
      <source :media="MEDIA" type="image/avif" :srcset="avifSet" :sizes="SIZES">
      <source :media="MEDIA" type="image/webp" :srcset="webpSet" :sizes="SIZES">
      <img
        :src="EMPTY"
        alt=""
        fetchpriority="high"
        decoding="async"
        draggable="false"
        class="size-full object-cover object-[70%_60%]"
      >
    </picture>
  </div>
</template>
