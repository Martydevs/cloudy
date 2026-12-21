<script setup lang="ts">
// Un mensaje del hilo del asistente. El de la persona es una burbuja a la derecha (texto plano). El del asistente lleva su
// avatar y, en orden: el razonamiento (solo si el preset lo manda; plegable, carga diferida), las consultas a Cloudy (una
// fila; desde dos, dentro de `ChatSteps`), el texto en Markdown saneado (`ChatMarkdown`: sin HTML ni scripts, enlaces en
// otra pestaña con `rel="noopener noreferrer"`) y las acciones (copiar, «Útil» / «No útil»), que no se ofrecen mientras
// transmite. Pinta igual un mensaje guardado que uno que llega del AI SDK: tienen la misma forma. Una consulta que no
// terminó solo se pinta mientras la respuesta llega: en una respuesta detenida o fallida se quedaría «consultando» para
// siempre (el servidor tampoco la guarda).
import type { AssistantRatingValue } from '#shared/constants/assistant'
import type { AssistantViewMessage } from '~/utils/assistant-chat'
import { messageText, reasoningText, toolViews } from '~/utils/assistant-chat'

const props = withDefaults(defineProps<{
  message: AssistantViewMessage
  /** Es la respuesta que está llegando. */
  streaming?: boolean
  rating?: AssistantRatingValue | null
  /** Se puede valorar (está guardada y terminó). */
  rateable?: boolean
}>(), { streaming: false, rating: null, rateable: false })
const emit = defineEmits<{ rate: [value: AssistantRatingValue] }>()

const text = computed(() => messageText(props.message))
const reasoning = computed(() => reasoningText(props.message))
const settled = (part: object) => ['output-available', 'output-error'].includes(String((part as { state?: unknown }).state))
const toolParts = computed(() => props.message.parts
  .filter(part => part.type.startsWith('tool-') || part.type === 'dynamic-tool')
  .filter(part => props.streaming || settled(part)))
const tools = computed(() => toolViews({ parts: toolParts.value }))
/** Todavía no llegó nada que mostrar: los puntos de «escribiendo». */
const empty = computed(() => !text.value && !reasoning.value && tools.value.length === 0)
const stepsOpen = ref(true)
const stepsLabel = computed(() => messages.assistant.lookups(tools.value.length, tools.value.some(tool => tool.web)))

const RATINGS = [
  { value: 'up', label: messages.assistant.useful, icon: 'lucide:thumbs-up' },
  { value: 'down', label: messages.assistant.notUseful, icon: 'lucide:thumbs-down' },
] as const
</script>

<template>
  <ChatMessage v-if="message.role === 'user'" class="justify-end" data-role="user">
    <ChatMessageContent class="max-w-[85%] bg-primary text-primary-content"><span class="sr-only">{{ messages.assistant.you }}: </span>{{ text }}</ChatMessageContent>
  </ChatMessage>
  <ChatMessage v-else data-role="assistant" :data-streaming="streaming || undefined">
    <ChatMessageAvatar :alt="messages.assistant.assistantName" fallback="IA" />
    <div class="flex min-w-0 flex-1 flex-col gap-2">
      <ChatLoader v-if="streaming && empty" variant="typing" :label="messages.assistant.typing" class="min-h-8" />
      <LazyChatReasoning v-if="reasoning" :streaming="streaming && !text">
        <LazyChatReasoningTrigger>{{ messages.assistant.reasoning }}</LazyChatReasoningTrigger>
        <LazyChatReasoningContent :content="reasoning" />
      </LazyChatReasoning>
      <AssistantLookup v-if="tools.length === 1" :view="tools[0]!" :part="toolParts[0]!" />
      <LazyChatSteps v-else-if="tools.length > 1" v-model:open="stepsOpen">
        <LazyChatStepsTrigger icon="lucide:search">{{ stepsLabel }}</LazyChatStepsTrigger>
        <LazyChatStepsContent>
          <LazyChatStepsItem v-for="(tool, index) in tools" :key="tool.key">
            <AssistantLookup :view="tool" :part="toolParts[index]!" />
          </LazyChatStepsItem>
        </LazyChatStepsContent>
      </LazyChatSteps>
      <ChatMessageContent v-if="text" markdown :content="text" class="bg-transparent px-0! py-0!" />
      <ChatMessageActions v-if="text && !streaming" class="-ml-2">
        <ChatAction :tooltip="messages.assistant.copy">
          <ChatCodeBlockCopy :code="text" :label="messages.assistant.copy" :copied-label="messages.assistant.copied" />
        </ChatAction>
        <template v-if="rateable">
          <ChatAction v-for="option in RATINGS" :key="option.value" :tooltip="option.label">
            <button
              type="button"
              class="btn btn-ghost btn-square"
              :aria-label="option.label"
              :aria-pressed="rating === option.value"
              @click="emit('rate', option.value)"
            >
              <Icon :name="option.icon" class="size-4" :class="{ 'fill-current text-primary': rating === option.value }" aria-hidden="true" />
            </button>
          </ChatAction>
        </template>
      </ChatMessageActions>
    </div>
  </ChatMessage>
</template>
