<script setup lang="ts">
// «Recientes» del asistente: los chats de quien entra, el de actividad más reciente primero, con el abierto marcado como
// página actual. Cuatro estados (cargando, vacío, error con «Reintentar», lista) y «Ver más» de 30 en 30. Cada fila tiene
// su menú con «Eliminar chat» (confirma y avisa). Va en el menú lateral y en la hoja móvil (`floating: false`: dentro de
// un `<dialog>` modal un menú pintado en `body` no se podría pulsar). En la hoja la lista no se desplaza por su cuenta
// (lo hace el cuerpo de la hoja): el menú de una fila se pinta dentro de la lista y una lista desplazable lo recortaría.
const props = withDefaults(defineProps<{ floating?: boolean }>(), { floating: true })
const emit = defineEmits<{ navigate: [] }>()

const route = useRoute()
const threads = useAssistantThreads()
onMounted(threads.ensureLoaded)

const current = computed(() => (typeof route.params.id === 'string' ? route.params.id : null))
const ROW_ACTIONS = [{ key: 'delete', label: messages.assistant.deleteChat, icon: 'lucide:trash-2', danger: true }]
const headingId = useId()

function onAction(thread: { id: string, title: string }, key: string) {
  if (key === 'delete') void threads.remove(thread)
}
</script>

<template>
  <section class="flex min-h-0 flex-col gap-1" :aria-labelledby="headingId">
    <h2 :id="headingId" class="px-3 pt-2 text-xs font-semibold uppercase tracking-wide text-base-content/70">
      {{ messages.assistant.recents }}
    </h2>

    <div v-if="threads.status.value === 'idle' || threads.status.value === 'loading'" class="px-2">
      <SkeletonList :rows="5" />
    </div>
    <!-- La columna es angosta aunque la ventana sea ancha: el aviso va siempre en columna (su `sm:flex-row` mira la ventana). -->
    <ErrorState
      v-else-if="threads.status.value === 'error'"
      class="mx-1 sm:flex-col! sm:items-start!"
      :message="messages.assistant.recentsError"
      @retry="threads.load()"
    />
    <EmptyState
      v-else-if="threads.items.value.length === 0"
      class="mx-1 py-5!"
      icon="lucide:messages-square"
      :title="messages.assistant.recentsEmpty"
      :description="messages.assistant.recentsEmptyHelp"
    />
    <template v-else>
      <ul class="flex min-h-0 flex-col gap-0.5" :class="props.floating ? 'overflow-y-auto overflow-x-clip' : ''" :data-scrolls="props.floating || undefined" :aria-labelledby="headingId">
        <li
          v-for="thread in threads.items.value"
          :key="thread.id"
          class="group flex items-center gap-1 rounded-field"
          :class="thread.id === current ? 'bg-primary/10' : 'hover:bg-base-200'"
        >
          <NuxtLink
            :to="`/asistente/${thread.id}`"
            class="flex min-h-11 min-w-0 flex-1 items-center rounded-field px-3 text-sm focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-current"
            :class="thread.id === current ? 'font-medium text-primary' : ''"
            :aria-current="thread.id === current ? 'page' : undefined"
            :title="thread.title"
            @click="emit('navigate')"
          >
            <span class="truncate">{{ thread.title }}</span>
          </NuxtLink>
          <ActionMenu
            :label="messages.assistant.chatActions(thread.title)"
            :items="ROW_ACTIONS"
            :floating="props.floating"
            @select="onAction(thread, $event)"
          />
        </li>
      </ul>
      <div v-if="threads.hasMore.value" class="px-1 pt-1">
        <button type="button" class="btn btn-ghost w-full justify-start font-normal" :disabled="threads.loadingMore.value" @click="threads.loadMore()">
          <span v-if="threads.loadingMore.value" class="loading loading-spinner loading-sm" aria-hidden="true" />
          {{ messages.assistant.recentsMore }}
        </button>
        <p v-if="threads.moreError.value" role="alert" class="px-3 text-sm text-error">{{ messages.assistant.recentsMoreError }}</p>
      </div>
    </template>
  </section>
</template>
