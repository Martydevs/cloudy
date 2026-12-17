<script setup lang="ts">
// Estado limpio del asistente: el marco de la página (`DashboardPage`, dueño del único `<h1>`) con el saludo que nombra a
// la persona, centrado en la columna. La caja, las sugerencias y el aviso van en la ranura. Se pinta en el SSR: el saludo
// es el LCP de `/asistente`. El centrado es «seguro» (`justify-center-safe`): en una pantalla baja el contenido que no cabe
// empieza arriba y se alcanza desplazando; con el centrado normal el saludo quedaría cortado por encima, sin forma de verlo.
const { profile } = useMe()
const firstName = computed(() => profile.value?.name.trim().split(/\s+/)[0] ?? '')
const greeting = computed(() => (firstName.value ? messages.assistant.greeting(firstName.value) : messages.assistant.greetingFallback))
</script>

<template>
  <DashboardPage
    :title="greeting"
    :description="messages.assistant.greetingHelp"
    :head-title="messages.assistant.assistantName"
    width="fluid"
    gap="lg"
    class="mx-auto min-h-0 w-full max-w-3xl flex-1 justify-center-safe overflow-y-auto p-4 text-center lg:p-6 [&_h1]:text-5xl"
  >
    <slot />
  </DashboardPage>
</template>
