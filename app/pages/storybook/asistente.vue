<script setup lang="ts">
// Storybook temporal de los componentes del asistente (`components/ui/chatbot/`, port a Vue + daisyUI de prompt-kit),
// en `/storybook/asistente` mientras se construye el asistente real (`/asistente`); se quita antes de cerrar el cambio: cada tarjeta muestra un componente con datos de ejemplo. No es la página final del asistente ni llama a
// ningún modelo; todo lo que «responde» aquí es simulado en el navegador.
import type { ChatToolPart } from '~/utils/chatbot'

definePageMeta({ layout: 'dashboard', access: 'private', roles: ['editor', 'admin'] })

// --- Entrada de mensaje ---------------------------------------------------------------------------------------------
const prompt = ref('')
const sending = ref(false)
const attachments = ref<File[]>([])
const sent = ref<string[]>([])
const { start: finishSending, stop: cancelSending } = useTimeoutFn(() => { sending.value = false }, 1500, { immediate: false })

function send() {
  const text = prompt.value.trim()
  if (sending.value || (!text && !attachments.value.length)) return
  sent.value = [text || `${attachments.value.length} adjunto(s)`, ...sent.value].slice(0, 3)
  prompt.value = ''
  attachments.value = []
  sending.value = true
  finishSending()
}

function stopSending() {
  cancelSending()
  sending.value = false
}

function attach(files: File[]) {
  attachments.value = [...attachments.value, ...files]
}

function detach(index: number) {
  attachments.value = attachments.value.filter((_, i) => i !== index)
}

// --- Sugerencias ----------------------------------------------------------------------------------------------------
const SUGGESTIONS = [
  '¿Qué canciones tenemos para el domingo?',
  'Resume las peticiones de oración de esta semana',
  'Busca el video de la alabanza del miércoles',
  '¿Quién está asignado al próximo día de trabajo?',
  'Arma un pack de sonidos para la actividad de niños',
]
const suggestionQuery = ref('')
const matchingSuggestions = computed(() => {
  const query = suggestionQuery.value.trim().toLowerCase()
  return SUGGESTIONS.filter(s => s.toLowerCase().includes(query))
})

// --- Mensajes -------------------------------------------------------------------------------------------------------
const ASSISTANT_REPLY = `Claro. Para el **domingo** tienes estas canciones en la colección *Servicio general*:

1. Cuán grande es Él
2. Sublime gracia
3. Way Maker

> Las tres ya tienen su presentación lista en **Canciones**.

Si quieres generar las presentaciones desde código:

\`\`\`ts
const songs = await $fetch('/api/songs/collections/servicio-general')
for (const song of songs.items) await generatePresentation(song.id)
\`\`\`

| Canción | Tono | Duración |
| --- | --- | --- |
| Cuán grande es Él | C | 4:10 |
| Sublime gracia | G | 3:45 |
`
const liked = ref<'up' | 'down' | null>(null)

// --- Conversación con scroll ------------------------------------------------------------------------------------------
interface DemoMessage { id: number, from: 'user' | 'assistant', text: string }
let nextId = 1
const conversation = ref<DemoMessage[]>([
  { id: nextId++, from: 'user', text: '¿Qué hay en la agenda de esta semana?' },
  { id: nextId++, from: 'assistant', text: 'Hay dos días de trabajo: el miércoles (19:00–21:30, alabanza) y el domingo (08:00–13:00, servicio general).' },
  { id: nextId++, from: 'user', text: '¿Quién está asignado el domingo?' },
  { id: nextId++, from: 'assistant', text: 'Ana (audio), Luis (video) y Marta (proyección). Falta confirmar quién opera las luces.' },
  { id: nextId++, from: 'user', text: '¿Y el material?' },
  { id: nextId++, from: 'assistant', text: 'La colección «Servicio general», la playlist «Domingo» y el pack de sonidos «Niños».' },
])
const streamingReply = ref(false)
const WORDS = 'Listo, agregué un recordatorio para confirmar a la persona de luces antes del sábado. También dejé una nota en el día del domingo para que el equipo la vea en el calendario y pueda revisar el material con tiempo.'.split(' ')
const { pause: stopReply, resume: resumeReply } = useIntervalFn(() => {
  const last = conversation.value.at(-1)
  if (!last || last.from !== 'assistant') return
  const shown = last.text ? last.text.split(' ').length : 0
  if (shown >= WORDS.length) {
    stopReply()
    streamingReply.value = false
    return
  }
  last.text = WORDS.slice(0, shown + 1).join(' ')
}, 90, { immediate: false })

function askInConversation() {
  if (streamingReply.value) return
  conversation.value.push({ id: nextId++, from: 'user', text: 'Recuérdame confirmar lo de las luces.' })
  conversation.value.push({ id: nextId++, from: 'assistant', text: '' })
  streamingReply.value = true
  resumeReply()
}

// --- Respuesta transmitida ------------------------------------------------------------------------------------------
const STREAM_TEXT = 'Esta respuesta aparece poco a poco, como si el modelo la estuviera escribiendo en este momento. Sirve para mostrar texto que llega por partes sin esperar a tenerlo completo.'
const streamMode = ref<'typewriter' | 'fade'>('typewriter')
const streamRun = ref(0)

// --- Razonamiento ---------------------------------------------------------------------------------------------------
const reasoningStreaming = ref(false)
const { start: startReasoning } = useTimeoutFn(() => { reasoningStreaming.value = false }, 3000, { immediate: false })
function simulateReasoning() {
  reasoningStreaming.value = true
  startReasoning()
}
const REASONING = `La persona pregunta por el **domingo**. Primero reviso el calendario para encontrar ese día de trabajo, luego leo el material asignado y por último compruebo qué canciones tienen presentación.`

const closedStepsOpen = ref(false)

// --- Herramientas ---------------------------------------------------------------------------------------------------
const TOOL_PARTS: ChatToolPart[] = [
  { type: 'buscarCanciones', state: 'input-streaming', input: { consulta: 'domingo' }, toolCallId: 'call_01' },
  { type: 'leerCalendario', state: 'input-available', input: { fecha: '2026-12-20' }, toolCallId: 'call_02' },
  {
    type: 'listarPeticiones',
    state: 'output-available',
    input: { desde: '2026-12-14', limite: 3 },
    output: { total: 3, peticiones: ['Salud de la familia Pérez', 'Trabajo para Luis', 'Viaje de los jóvenes'] },
    toolCallId: 'call_03',
  },
  { type: 'descargarVideo', state: 'output-error', input: { id: 'privateVid1' }, errorText: 'El video es privado y no se puede descargar.', toolCallId: 'call_04' },
]

// --- Barras ---------------------------------------------------------------------------------------------------------
const lastAction = ref('')
const feedbackVisible = ref(true)

// --- Imagen ---------------------------------------------------------------------------------------------------------
const imageBytes = shallowRef<Uint8Array>()
const imageBase64 = ref<string>()
onMounted(async () => {
  try {
    const buffer = await $fetch<ArrayBuffer>('/favicon.svg', { responseType: 'arrayBuffer' })
    const bytes = new Uint8Array(buffer)
    imageBytes.value = bytes
    imageBase64.value = btoa(String.fromCharCode(...bytes))
  }
  catch {
    // Sin imagen se queda el esqueleto, que también es un estado del componente.
  }
})
</script>

<template>
  <DashboardPage
    title="Storybook del asistente"
    description="Página de referencia temporal con los componentes de la interfaz del asistente. Sirve para construir el asistente real y se quitará antes de publicarlo; nada aquí llama a un modelo."
    gap="sm"
    width="fluid"
  >
    <div class="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-2">
      <!-- Entrada de mensaje -->
      <AssistantStory
        class="xl:col-span-2"
        title="Entrada de mensaje"
        description="Caja de texto que crece con lo escrito, con acciones y adjuntos. Intro envía; Mayús+Intro hace un salto de línea. Mientras «responde» el botón de enviar se vuelve «Detener»."
        :components="['ChatPromptInput', 'ChatPromptInputTextarea', 'ChatPromptInputActions', 'ChatAction', 'ChatFileUpload']"
      >
        <ChatFileUpload @files="attach">
          <ChatPromptInput v-model="prompt" :loading="sending" class="w-full" @submit="send">
            <ul v-if="attachments.length" class="flex flex-wrap gap-2 px-2 pb-2" aria-label="Adjuntos">
              <li v-for="(file, index) in attachments" :key="`${file.name}-${index}`" class="badge badge-soft h-auto gap-1 py-1 pr-0">
                <Icon name="lucide:paperclip" class="size-3.5" aria-hidden="true" />
                <span class="max-w-40 truncate">{{ file.name }}</span>
                <span class="text-base-content/70">{{ formatBytes(file.size) }}</span>
                <button type="button" class="btn btn-ghost btn-circle size-11" :aria-label="`Quitar ${file.name}`" @click.stop="detach(index)">
                  <Icon name="lucide:x" class="size-4" aria-hidden="true" />
                </button>
              </li>
            </ul>
            <ChatPromptInputTextarea placeholder="Pregúntale algo al asistente…" />
            <ChatPromptInputActions class="justify-between pt-2">
              <div class="flex items-center gap-1">
                <ChatAction tooltip="Adjuntar archivos">
                  <ChatFileUploadTrigger class="btn btn-ghost btn-circle" aria-label="Adjuntar archivos">
                    <Icon name="lucide:paperclip" class="size-5" aria-hidden="true" />
                  </ChatFileUploadTrigger>
                </ChatAction>
                <ChatAction tooltip="Buscar en el drive">
                  <button type="button" class="btn btn-ghost btn-circle" aria-label="Buscar en el drive">
                    <Icon name="lucide:search" class="size-5" aria-hidden="true" />
                  </button>
                </ChatAction>
              </div>
              <ChatAction :tooltip="sending ? 'Detener' : 'Enviar'">
                <button
                  v-if="sending"
                  type="button"
                  class="btn btn-primary btn-circle"
                  aria-label="Detener"
                  @click="stopSending"
                >
                  <Icon name="lucide:square" class="size-4 fill-current" aria-hidden="true" />
                </button>
                <button
                  v-else
                  type="button"
                  class="btn btn-primary btn-circle"
                  aria-label="Enviar"
                  :disabled="!prompt.trim() && !attachments.length"
                  @click="send"
                >
                  <Icon name="lucide:arrow-up" class="size-5" aria-hidden="true" />
                </button>
              </ChatAction>
            </ChatPromptInputActions>
          </ChatPromptInput>
          <ChatFileUploadContent>
            <div class="flex flex-col items-center gap-2 rounded-box border-2 border-dashed border-primary bg-base-100 p-8 text-center">
              <Icon name="lucide:upload" class="size-8 text-primary" aria-hidden="true" />
              <p class="font-medium">Suelta los archivos para adjuntarlos</p>
            </div>
          </ChatFileUploadContent>
        </ChatFileUpload>
        <p class="mt-3 text-sm text-base-content/70" role="status">
          <template v-if="sending">Enviando…</template>
          <template v-else-if="sent.length">Último envío: «{{ sent[0] }}»</template>
          <template v-else>Arrastra archivos a la ventana o usa el clip para adjuntarlos.</template>
        </p>
        <div class="mt-4">
          <p class="mb-2 text-sm font-medium">Desactivada</p>
          <ChatPromptInput model-value="" disabled>
            <ChatPromptInputTextarea placeholder="El asistente no está disponible" />
          </ChatPromptInput>
        </div>
      </AssistantStory>

      <!-- UI generativa: json-render + AI SDK (Vue). Su JS (json-render, zod, AI SDK) baja solo cuando la tarjeta se ve. -->
      <AssistantStory
        class="xl:col-span-2"
        title="UI generativa (json-render + AI SDK)"
        description="El asistente responde con texto y con una interfaz armada con los componentes del catálogo. Aquí el modelo está simulado en el navegador, pero el flujo es el real: useChat de @ai-sdk/vue → pipeJsonRender → useJsonRenderMessage → Renderer."
        :components="['ChatGenerativeMessage', 'ChatGenerativeUi', 'generativeUiCatalog', 'useChat (@ai-sdk/vue)']"
      >
        <LazyAssistantGenerativeUiStory hydrate-on-visible />
      </AssistantStory>

      <!-- Sugerencias -->
      <AssistantStory
        title="Sugerencias"
        description="Píldoras para empezar una conversación y, al escribir, una lista que resalta la parte que coincide."
        :components="['ChatPromptSuggestion']"
      >
        <div class="flex flex-wrap gap-2">
          <ChatPromptSuggestion v-for="text in SUGGESTIONS.slice(0, 3)" :key="text" :text="text" @click="suggestionQuery = text" />
        </div>
        <label class="input mt-4 w-full">
          <Icon name="lucide:search" class="size-5! text-base-content/70" aria-hidden="true" />
          <input v-model="suggestionQuery" type="search" class="grow" placeholder="Escribe para filtrar (p. ej. «domingo»)" aria-label="Filtrar sugerencias">
        </label>
        <ul v-if="suggestionQuery.trim()" class="mt-2 flex flex-col" aria-label="Sugerencias que coinciden">
          <li v-for="text in matchingSuggestions" :key="text">
            <ChatPromptSuggestion :text="text" :highlight="suggestionQuery" @click="suggestionQuery = text" />
          </li>
          <li v-if="!matchingSuggestions.length" class="px-3 py-2 text-sm text-base-content/70">Ninguna sugerencia coincide.</li>
        </ul>
        <p v-else class="mt-2 px-3 py-2 text-sm text-base-content/70">Escribe arriba para ver la lista con la coincidencia resaltada.</p>
      </AssistantStory>

      <!-- Mensajes -->
      <AssistantStory
        title="Mensajes"
        description="Burbuja de la persona, respuesta del asistente en Markdown (saneado) con código resaltado, y acciones con tooltip."
        :components="['ChatMessage', 'ChatMessageAvatar', 'ChatMessageContent', 'ChatMessageActions', 'ChatAction', 'ChatCodeBlockCopy']"
      >
        <div class="flex flex-col gap-6">
          <ChatMessage class="justify-end">
            <ChatMessageContent class="max-w-[85%] bg-primary text-primary-content" content="¿Qué canciones tenemos para el domingo?" />
          </ChatMessage>
          <ChatMessage>
            <ChatMessageAvatar alt="Asistente" fallback="IA" />
            <div class="flex min-w-0 flex-1 flex-col gap-1">
              <ChatMessageContent markdown :content="ASSISTANT_REPLY" class="bg-transparent p-0" />
              <ChatMessageActions>
                <ChatAction tooltip="Copiar">
                  <ChatCodeBlockCopy :code="ASSISTANT_REPLY" />
                </ChatAction>
                <ChatAction tooltip="Útil">
                  <button type="button" class="btn btn-ghost btn-square" aria-label="Útil" :aria-pressed="liked === 'up'" @click="liked = liked === 'up' ? null : 'up'">
                    <Icon name="lucide:thumbs-up" class="size-4" :class="{ 'text-primary': liked === 'up' }" aria-hidden="true" />
                  </button>
                </ChatAction>
                <ChatAction tooltip="No útil">
                  <button type="button" class="btn btn-ghost btn-square" aria-label="No útil" :aria-pressed="liked === 'down'" @click="liked = liked === 'down' ? null : 'down'">
                    <Icon name="lucide:thumbs-down" class="size-4" :class="{ 'text-primary': liked === 'down' }" aria-hidden="true" />
                  </button>
                </ChatAction>
              </ChatMessageActions>
            </div>
          </ChatMessage>
        </div>
      </AssistantStory>

      <!-- Conversación -->
      <AssistantStory
        title="Conversación con scroll"
        description="Se queda pegada al último mensaje mientras llega la respuesta. Si subes, deja de seguirla y aparece el botón para volver al final."
        :components="['ChatContainer', 'ChatContainerContent', 'ChatScrollButton', 'ChatLoader']"
      >
        <ChatContainer class="h-80 rounded-box border border-base-300 bg-base-200/50">
          <ChatContainerContent class="gap-4 p-4">
            <ChatMessage v-for="message in conversation" :key="message.id" :class="{ 'justify-end': message.from === 'user' }">
              <ChatMessageAvatar v-if="message.from === 'assistant'" alt="Asistente" fallback="IA" />
              <ChatMessageContent
                v-if="message.text"
                :content="message.text"
                class="max-w-[85%]"
                :class="message.from === 'user' ? 'bg-primary text-primary-content' : 'bg-base-100'"
              />
              <ChatLoader v-else variant="typing" label="El asistente está escribiendo" class="self-center" />
            </ChatMessage>
          </ChatContainerContent>
          <template #overlay>
            <div class="absolute bottom-3 right-3">
              <ChatScrollButton />
            </div>
          </template>
        </ChatContainer>
        <button type="button" class="btn mt-3" :disabled="streamingReply" @click="askInConversation">
          <Icon name="lucide:message-square-plus" class="size-5" aria-hidden="true" />
          Enviar un mensaje de prueba
        </button>
      </AssistantStory>

      <!-- Respuesta transmitida -->
      <AssistantStory
        title="Respuesta transmitida"
        description="Texto que aparece poco a poco: letra a letra o palabra a palabra. También acepta un flujo (AsyncIterable) como el textStream del AI SDK."
        :components="['ChatResponseStream', 'useTextStream']"
      >
        <div class="flex flex-wrap items-center gap-2">
          <div class="join" role="group" aria-label="Modo">
            <button type="button" class="btn join-item" :class="{ 'btn-active': streamMode === 'typewriter' }" :aria-pressed="streamMode === 'typewriter'" @click="streamMode = 'typewriter'; streamRun++">Máquina de escribir</button>
            <button type="button" class="btn join-item" :class="{ 'btn-active': streamMode === 'fade' }" :aria-pressed="streamMode === 'fade'" @click="streamMode = 'fade'; streamRun++">Desvanecer</button>
          </div>
          <button type="button" class="btn btn-ghost" @click="streamRun++">
            <Icon name="lucide:rotate-ccw" class="size-5" aria-hidden="true" />
            Repetir
          </button>
        </div>
        <ChatResponseStream
          :key="`${streamMode}-${streamRun}`"
          :text-stream="STREAM_TEXT"
          :mode="streamMode"
          :speed="streamMode === 'fade' ? 30 : 40"
          class="mt-4 min-h-24 rounded-box bg-base-200 p-4"
        />
      </AssistantStory>

      <!-- Razonamiento -->
      <AssistantStory
        title="Razonamiento"
        description="El razonamiento del modelo, plegable. Se abre solo mientras se transmite y se cierra al terminar."
        :components="['ChatReasoning', 'ChatReasoningTrigger', 'ChatReasoningContent', 'ChatThinkingBar']"
      >
        <ChatReasoning :streaming="reasoningStreaming">
          <ChatReasoningTrigger>{{ reasoningStreaming ? 'Razonando…' : 'Ver razonamiento' }}</ChatReasoningTrigger>
          <ChatReasoningContent markdown :content="REASONING" />
        </ChatReasoning>
        <button type="button" class="btn mt-3" :disabled="reasoningStreaming" @click="simulateReasoning">
          <Icon name="lucide:brain" class="size-5" aria-hidden="true" />
          Simular razonamiento
        </button>
      </AssistantStory>

      <!-- Cadena de pensamiento y pasos -->
      <AssistantStory
        title="Cadena de pensamiento y pasos"
        description="Lo que hizo el modelo para responder, en pasos plegables unidos por una línea, o como una traza con barra lateral."
        :components="['ChatChainOfThought', 'ChatChainOfThoughtStep', 'ChatChainOfThoughtTrigger', 'ChatChainOfThoughtContent', 'ChatChainOfThoughtItem', 'ChatSteps', 'ChatStepsTrigger', 'ChatStepsContent', 'ChatStepsItem', 'ChatStepsBar']"
      >
        <ChatChainOfThought>
          <ChatChainOfThoughtStep>
            <ChatChainOfThoughtTrigger icon="lucide:calendar">Buscar el día de trabajo del domingo</ChatChainOfThoughtTrigger>
            <ChatChainOfThoughtContent>
              <ChatChainOfThoughtItem>Encontré «Servicio general» el 20 de diciembre, de 08:00 a 13:00.</ChatChainOfThoughtItem>
              <ChatChainOfThoughtItem>Tiene tres personas asignadas.</ChatChainOfThoughtItem>
            </ChatChainOfThoughtContent>
          </ChatChainOfThoughtStep>
          <ChatChainOfThoughtStep>
            <ChatChainOfThoughtTrigger icon="lucide:music">Revisar el material</ChatChainOfThoughtTrigger>
            <ChatChainOfThoughtContent>
              <ChatChainOfThoughtItem>La colección «Servicio general» tiene tres canciones con presentación.</ChatChainOfThoughtItem>
            </ChatChainOfThoughtContent>
          </ChatChainOfThoughtStep>
          <ChatChainOfThoughtStep>
            <ChatChainOfThoughtTrigger>Redactar la respuesta</ChatChainOfThoughtTrigger>
            <ChatChainOfThoughtContent>
              <ChatChainOfThoughtItem>Listo para responder.</ChatChainOfThoughtItem>
            </ChatChainOfThoughtContent>
          </ChatChainOfThoughtStep>
        </ChatChainOfThought>
        <div class="divider" />
        <ChatSteps>
          <ChatStepsTrigger icon="lucide:search">Búsqueda en el drive: «presentación domingo»</ChatStepsTrigger>
          <ChatStepsContent>
            <ChatStepsItem>Buscando en Archivos…</ChatStepsItem>
            <ChatStepsItem>3 resultados en la carpeta «Domingo».</ChatStepsItem>
            <ChatStepsItem>Elegí «presentacion-20-dic.pptx» por ser la más reciente.</ChatStepsItem>
          </ChatStepsContent>
        </ChatSteps>
        <ChatSteps v-model:open="closedStepsOpen">
          <ChatStepsTrigger>Pasos cerrados por defecto</ChatStepsTrigger>
          <ChatStepsContent>
            <template #bar>
              <ChatStepsBar class="bg-primary/40" />
            </template>
            <ChatStepsItem>Con una barra de otro color.</ChatStepsItem>
          </ChatStepsContent>
        </ChatSteps>
      </AssistantStory>

      <!-- Herramientas -->
      <AssistantStory
        title="Llamadas a herramientas"
        description="Cada llamada del modelo a una herramienta con su estado, entrada, salida o error. Recibe la parte tool-* del AI SDK."
        :components="['ChatTool']"
      >
        <div class="flex flex-col gap-3">
          <ChatTool v-for="(part, index) in TOOL_PARTS" :key="part.toolCallId" :tool-part="part" :default-open="index === 2" />
        </div>
      </AssistantStory>

      <!-- Fuentes -->
      <AssistantStory
        title="Fuentes"
        description="Citas dentro de la respuesta. Al pasar el puntero o enfocar la cita aparece una tarjeta con el título y la descripción."
        :components="['ChatSource', 'ChatSourceTrigger', 'ChatSourceContent']"
      >
        <p class="leading-8">
          La letra de «Sublime gracia» fue escrita por John Newton en 1772
          <ChatSource href="https://es.wikipedia.org/wiki/Amazing_Grace">
            <ChatSourceTrigger :label="1" />
            <ChatSourceContent title="Amazing Grace — Wikipedia" description="Himno cristiano publicado en 1779, con letra del poeta y clérigo inglés John Newton." />
          </ChatSource>
          y su melodía más conocida se publicó en 1835
          <ChatSource href="https://www.letras.com/">
            <ChatSourceTrigger />
            <ChatSourceContent title="Letras.com" description="Letras de canciones, de donde Canciones obtiene las letras para las presentaciones." />
          </ChatSource>.
        </p>
      </AssistantStory>

      <!-- Avisos -->
      <AssistantStory
        title="Avisos del sistema"
        description="Mensajes del sistema dentro de la conversación: informativo, error y advertencia, con borde o relleno y un botón opcional."
        :components="['ChatSystemMessage']"
      >
        <div class="flex flex-col gap-3">
          <ChatSystemMessage>El asistente solo ve los archivos de tu drive y el calendario del equipo.</ChatSystemMessage>
          <ChatSystemMessage variant="error" fill cta="Reintentar" @cta="lastAction = 'Reintentar'">No se pudo obtener la respuesta. Revisa tu conexión.</ChatSystemMessage>
          <ChatSystemMessage variant="warning">Quedan pocos créditos del modelo este mes.</ChatSystemMessage>
          <ChatSystemMessage variant="warning" fill icon="lucide:clock">La conversación se borrará en 30 días.</ChatSystemMessage>
          <ChatSystemMessage fill hide-icon>Aviso sin icono, con relleno.</ChatSystemMessage>
        </div>
      </AssistantStory>

      <!-- Carga -->
      <AssistantStory
        title="Indicadores de carga"
        description="Doce variantes en tres tamaños para mostrar que el asistente está trabajando."
        :components="['ChatLoader', 'ChatTextShimmer', 'ChatThinkingBar']"
      >
        <ul class="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <li v-for="variant in CHAT_LOADER_VARIANTS" :key="variant" class="flex flex-col items-center gap-2 rounded-box border border-base-300 p-3">
            <ChatLoader :variant="variant" size="lg" />
            <span class="font-mono text-xs text-base-content/70">{{ variant }}</span>
          </li>
        </ul>
        <div class="mt-4 flex flex-col gap-2">
          <ChatTextShimmer class="text-lg">Buscando en el calendario…</ChatTextShimmer>
          <ChatThinkingBar @click="lastAction = 'Ver razonamiento'" @stop="lastAction = 'Responder ahora'" />
          <ChatThinkingBar text="Leyendo las peticiones" />
        </div>
      </AssistantStory>

      <!-- Valoración -->
      <AssistantStory
        title="Valoración de la respuesta"
        description="Barra para que la persona diga si la respuesta le sirvió."
        :components="['ChatFeedbackBar']"
      >
        <ChatFeedbackBar
          v-if="feedbackVisible"
          @helpful="lastAction = 'Útil'"
          @not-helpful="lastAction = 'No útil'"
          @close="feedbackVisible = false"
        >
          <template #icon>
            <Icon name="lucide:message-circle-heart" class="size-5 text-primary" aria-hidden="true" />
          </template>
        </ChatFeedbackBar>
        <button v-else type="button" class="btn" @click="feedbackVisible = true">Volver a mostrar</button>
        <p class="mt-3 text-sm text-base-content/70" role="status">{{ lastAction ? `Última acción: ${lastAction}` : 'Aún no hay acciones.' }}</p>
      </AssistantStory>

      <!-- Código e imagen -->
      <AssistantStory
        title="Código e imagen"
        description="Bloque de código resaltado (sigue al tema claro u oscuro) con cabecera y copiar, e imagen recibida en memoria (base64 o bytes)."
        :components="['ChatCodeBlock', 'ChatCodeBlockGroup', 'ChatCodeBlockCode', 'ChatCodeBlockCopy', 'ChatImage']"
      >
        <ChatCodeBlock>
          <ChatCodeBlockGroup class="border-b border-base-300 py-1 pl-4 pr-1">
            <span class="font-mono text-xs text-base-content/70">server/api/asistente.post.ts</span>
            <ChatCodeBlockCopy :code="'const result = await generateText({ model, prompt })'" />
          </ChatCodeBlockGroup>
          <ChatCodeBlockCode language="ts" code="const result = await generateText({ model, prompt })" />
        </ChatCodeBlock>
        <div class="mt-4 grid grid-cols-3 gap-3">
          <figure class="flex flex-col gap-1">
            <ChatImage alt="Logo de Cloudy (base64)" media-type="image/svg+xml" :base64="imageBase64" class="size-20" />
            <figcaption class="text-xs text-base-content/70">base64</figcaption>
          </figure>
          <figure class="flex flex-col gap-1">
            <ChatImage alt="Logo de Cloudy (bytes)" media-type="image/svg+xml" :uint8-array="imageBytes" class="size-20" />
            <figcaption class="text-xs text-base-content/70">Uint8Array</figcaption>
          </figure>
          <figure class="flex flex-col gap-1">
            <ChatImage alt="Imagen generándose" class="size-20" />
            <figcaption class="text-xs text-base-content/70">Cargando</figcaption>
          </figure>
        </div>
      </AssistantStory>
    </div>
  </DashboardPage>
</template>
