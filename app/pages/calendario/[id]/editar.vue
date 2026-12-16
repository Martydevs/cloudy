<script setup lang="ts">
// Editar un día de trabajo (solo administradores). El día se pide en el navegador y el formulario se monta cuando ya
// llegó (toma sus valores iniciales una vez); si el día ya no existe, lo dice y ofrece volver.
import type { WorkDayDetail } from '#shared/types/api'

definePageMeta({ layout: 'dashboard', access: 'private', roles: ['admin'] })

const m = messages.calendar
const route = useRoute()
const id = String(route.params.id)
// Clave propia: no comparte datos con el detalle (`work-day-<id>`), que pudo quedar con una copia anterior.
const { data: day, pending, error, refresh } = useApiFetch<WorkDayDetail>(`/api/calendario/${id}`, { server: false, key: `work-day-edit-${id}` })
const gone = computed(() => error.value?.statusCode === 404)
</script>

<template>
  <!-- Con el día ya cargado el marco (encabezado y título de la pestaña) lo pone `WorkDayForm`. -->
  <WorkDayForm v-if="day && !error && !pending" :day="day" />
  <DashboardPage v-else :title="m.editTitle" width="form" gap="lg">
    <EmptyState v-if="gone" icon="lucide:calendar-x" :title="m.gone">
      <NuxtLink to="/calendario" class="btn btn-primary">{{ m.back }}</NuxtLink>
    </EmptyState>
    <ErrorState v-else-if="error" :message="m.load.day" @retry="refresh()" />
    <div v-else aria-busy="true">
      <SkeletonList :rows="4" />
    </div>
  </DashboardPage>
</template>
