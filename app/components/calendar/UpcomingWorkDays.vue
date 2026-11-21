<script setup lang="ts">
// Lista «Próximos días» (30 días). Va en el SSR: es la lectura rápida en el teléfono y la alternativa accesible al
// calendario (todo lo que se ve allí está aquí como texto y botones). El estado solo se lee: los turnos se inician y se
// finalizan (con su foto) desde el detalle del día.
import type { WorkDay } from '#shared/types/api'

const props = withDefaults(defineProps<{
  days: WorkDay[] | null
  pending?: boolean
  error?: Error | null
  canManage?: boolean
}>(), { pending: false, error: null, canManage: false })

const emit = defineEmits<{
  retry: []
  open: [day: WorkDay]
  schedule: []
}>()

const m = messages.calendar

function people(day: WorkDay): string {
  if (day.members.length === 0) return m.noMembers
  return day.members.map(member => (member.active ? member.name : m.inactiveMember)).join(', ')
}

const finished = (day: WorkDay) => day.slots.filter(slot => slot.status === 'finished').length

const items = computed(() => props.days ?? [])
</script>

<template>
  <SkeletonList v-if="!days && pending" :rows="3" />
  <ErrorState v-else-if="error && !days" :message="m.load.upcoming" @retry="emit('retry')" />
  <EmptyState
    v-else-if="items.length === 0"
    icon="lucide:calendar-days"
    :title="m.upcomingEmpty"
    :description="canManage ? m.upcomingEmptyAdmin : m.upcomingEmptyEditor"
  >
    <button v-if="canManage" type="button" class="btn btn-primary" @click="emit('schedule')">
      <Icon name="lucide:calendar-plus" class="size-5" aria-hidden="true" />
      {{ m.schedule }}
    </button>
  </EmptyState>
  <ul v-else class="grid gap-3 lg:grid-cols-2" :aria-label="m.upcomingTitle">
    <li
      v-for="day in items"
      :key="day.id"
      class="flex flex-col gap-3 rounded-box border border-base-300 bg-base-100 p-3"
    >
      <button
        type="button"
        class="flex min-h-11 min-w-0 flex-1 flex-col gap-1 rounded-field text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        :aria-label="`Ver ${day.title}, ${formatWorkDate(day.date)}`"
        @click="emit('open', day)"
      >
        <span class="text-sm text-base-content/70 first-letter:uppercase">{{ formatWorkDate(day.date) }} · {{ formatSlots(day.slots) }}</span>
        <span class="break-words font-semibold">{{ day.title }}</span>
        <WorkDayBadges :kind="day.kind" :status="day.status" />
        <span class="text-sm text-base-content/70">{{ m.slotsDone(finished(day), day.slots.length) }}</span>
        <span class="text-sm text-base-content/70">
          <Icon name="lucide:map-pin" class="size-3.5 align-[-2px]" aria-hidden="true" />
          {{ day.auditorium }}
        </span>
        <span class="text-sm text-base-content/70">
          <Icon name="lucide:users" class="size-3.5 align-[-2px]" aria-hidden="true" />
          {{ people(day) }}
          <template v-if="day.materialCount > 0"> · {{ pluralize(day.materialCount, 'adjunto', 'adjuntos') }}</template>
        </span>
      </button>
    </li>
  </ul>
</template>
