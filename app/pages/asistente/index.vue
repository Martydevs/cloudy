<script setup lang="ts">
// Estado limpio del asistente (`/asistente`): saludo con el nombre de la persona. «Nuevo chat» trae aquí y no crea nada
// hasta enviar el primer mensaje. Layout `assistant`: menú lateral y hoja móvil propios del asistente.
definePageMeta({ layout: 'assistant', access: 'private', roles: ['editor', 'admin'] })

const { profile } = useMe()
const firstName = computed(() => profile.value?.name.split(' ')[0] ?? '')
const greeting = computed(() => (firstName.value ? messages.assistant.greeting(firstName.value) : messages.assistant.greetingFallback))
</script>

<template>
  <DashboardPage
    :title="greeting"
    :description="messages.assistant.greetingHelp"
    :head-title="messages.assistant.assistantName"
    width="fluid"
    class="min-h-0 flex-1 items-center justify-center p-4 text-center lg:p-6"
  />
</template>
