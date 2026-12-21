<script setup lang="ts">
// Fila de una consulta del asistente a los datos de Cloudy: `ChatTool` con el nombre en español de la consulta (con brillo
// mientras corre), su resumen cuando terminó («3 días de trabajo») y, si trae `pagina`, el enlace a la página de Cloudy de
// donde salió. El enlace va fuera del botón del desplegable (un enlace dentro de un botón no se puede usar).
// La búsqueda web (`view.web`) es una fila fija con sus fuentes externas, que `toolViews` ya validó: se abren en otra
// pestaña y nunca son un enlace interno.
import type { AssistantToolView } from '~/utils/assistant-chat'
import type { ChatToolPart } from '~/utils/chatbot'

const props = defineProps<{
  view: AssistantToolView
  /** La parte `tool-*` tal cual (entrada, salida, error), para el detalle. */
  part: { type: string } & Record<string, unknown>
}>()

const running = computed(() => props.view.state === 'input-streaming' || props.view.state === 'input-available')

// Para el asistente una consulta con su entrada lista ya está corriendo en el servidor: se muestra como «Procesando».
const toolPart = computed<ChatToolPart>(() => ({
  type: props.part.type,
  state: running.value ? 'input-streaming' : props.view.state,
  input: props.part.input as ChatToolPart['input'],
  output: props.part.output as ChatToolPart['output'],
  toolCallId: props.part.toolCallId as string | undefined,
  errorText: props.part.errorText as string | undefined,
}))
</script>

<template>
  <div class="flex min-w-0 flex-col items-start gap-1" :data-lookup="view.name" :data-state="view.state">
    <!-- La búsqueda web no se despliega (su entrada va vacía y el resultado son las fuentes): una fila y sus enlaces. -->
    <template v-if="view.web">
      <div class="flex min-h-11 w-full items-center gap-2 rounded-box border border-base-300 px-3 text-sm" role="status">
        <Icon name="lucide:globe" class="size-4 shrink-0" aria-hidden="true" />
        <ChatTextShimmer v-if="running">{{ view.label }}</ChatTextShimmer>
        <span v-else>{{ view.label }}</span>
      </div>
      <a
        v-for="source in view.sources"
        :key="source.url"
        :href="source.url"
        target="_blank"
        rel="noopener noreferrer"
        class="link link-primary inline-flex min-h-11 items-center gap-2 text-sm [overflow-wrap:anywhere]"
      >
        <Icon name="lucide:external-link" class="size-4 shrink-0" aria-hidden="true" />
        {{ source.title }}
      </a>
    </template>
    <ChatTool v-else :tool-part="toolPart" class="w-full">
      <template #title>
        <!-- Sin `truncate`: a 360 px el estado ocupa media fila y el resumen se perdería; el título baja de línea. -->
        <ChatTextShimmer v-if="running" class="min-w-0 text-sm">{{ view.label }}</ChatTextShimmer>
        <span v-else class="min-w-0 text-sm font-medium">
          {{ view.label }}<span v-if="view.summary" class="font-normal text-base-content/70"> · {{ view.summary }}</span>
        </span>
      </template>
    </ChatTool>
    <NuxtLink v-if="view.page" :to="view.page" class="link link-primary inline-flex min-h-11 items-center gap-1 text-sm">
      <Icon name="lucide:arrow-up-right" class="size-4" aria-hidden="true" />
      {{ messages.assistant.lookupSource }}<span class="sr-only">: {{ view.label }}</span>
    </NuxtLink>
  </div>
</template>
