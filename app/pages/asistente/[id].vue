<script setup lang="ts">
// Un chat del asistente (`/asistente/<id>`). Cuatro estados: cargando, error con reintento, «este chat ya no está»
// (también para un id que no es UUID, y para el chat de otra persona: el servidor responde igual que si no existiera) y
// el chat. El título de la pestaña es el del chat.
import type { AssistantThreadDetail } from '#shared/types/api'
import { isUuid } from '#shared/validation/core'

definePageMeta({ layout: 'assistant', access: 'private', roles: ['editor', 'admin'] })

const route = useRoute()
const id = computed(() => String(route.params.id ?? ''))
const valid = computed(() => isUuid(id.value))

const { data: thread, pending, error, refresh } = useApiFetch<AssistantThreadDetail>(() => `/api/asistente/hilos/${id.value}`, {
  key: `assistant-thread-${id.value}`,
  server: false,
  immediate: valid.value,
  watch: false,
})
const notFound = computed(() => !valid.value || error.value?.statusCode === 404)
</script>

<template>
  <DashboardPage
    :title="thread?.title ?? ''"
    :head-title="thread?.title ?? messages.assistant.assistantName"
    width="fluid"
    class="min-h-0 flex-1 p-4 lg:p-6"
  >
    <EmptyState v-if="notFound" icon="lucide:message-square-off" :title="messages.assistant.missingTitle" :description="messages.assistant.missingHelp">
      <NuxtLink to="/asistente" class="btn btn-primary">{{ messages.assistant.newChat }}</NuxtLink>
    </EmptyState>
    <SkeletonList v-else-if="!thread && (pending || !error)" :rows="4" />
    <ErrorState v-else-if="!thread" :message="messages.assistant.loadError" @retry="refresh()" />
  </DashboardPage>
</template>
