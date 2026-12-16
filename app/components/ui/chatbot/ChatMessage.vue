<script setup lang="ts">
// Fila de un mensaje (port de `Message` de prompt-kit): avatar, contenido y acciones. Para alinear a la derecha los
// mensajes de la persona, quien la usa añade `justify-end`. Arriba (`items-start`): en una respuesta larga el avatar queda
// junto a su primera línea, no a media altura.
</script>

<template>
  <div class="flex items-start gap-3">
    <slot />
  </div>
</template>
