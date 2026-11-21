<script setup lang="ts">
// Aviso «Día activo»: los días de trabajo de hoy que están «En proceso», en todas las páginas del equipo. Los trae el
// pulso (sondeo de 5 s, `usePulse`), así que aparece y se actualiza solo; sin días activos no se dibuja nada. Cada fila
// lleva al calendario en la fecha del día.
const { activeWorkDays } = usePulse()
const m = messages.calendar
</script>

<template>
  <div role="status" aria-live="polite" :aria-label="m.active.region">
    <ul v-if="activeWorkDays.length > 0" class="flex flex-col gap-2 px-3 pt-3 lg:px-4">
      <li v-for="day in activeWorkDays" :key="day.id">
        <NuxtLink
          :to="{ path: '/calendario', query: { fecha: day.date } }"
          class="alert alert-info alert-soft flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 py-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          :aria-label="m.active.open(day.title)"
        >
          <span class="relative flex size-3 shrink-0" aria-hidden="true">
            <span class="absolute inline-flex size-full animate-ping rounded-full bg-info opacity-75 motion-reduce:animate-none" />
            <span class="relative inline-flex size-3 rounded-full bg-info" />
          </span>
          <span class="min-w-0 flex-1 basis-40 break-words">
            <span class="font-semibold">{{ m.active.label }}:</span> {{ day.title }}
            <span class="text-base-content/70">· {{ day.auditorium }}</span>
          </span>
          <span class="badge badge-info">{{ m.slotsDone(day.finishedSlots, day.totalSlots) }}</span>
        </NuxtLink>
      </li>
    </ul>
  </div>
</template>
