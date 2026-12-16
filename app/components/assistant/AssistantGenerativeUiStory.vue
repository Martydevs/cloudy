<script setup lang="ts">
// Demostración de la UI generativa en `/asistente`: `useChat` de `@ai-sdk/vue` con un transporte simulado
// (`createDemoUiTransport`, sin servidor ni modelo) que responde en el formato «inline» de json-render. Cada respuesta pasa
// por `pipeJsonRender` y la pinta `ChatGenerativeMessage` con los componentes del catálogo. Para el asistente real basta con
// cambiar el transporte por `DefaultChatTransport({ api: '/api/asistente' })` y que el endpoint use
// `generativeUiCatalog.prompt({ mode: 'inline' })` como prompt de sistema.
// La página la carga con `<LazyAssistantGenerativeUiStory>`: json-render, zod y el AI SDK no van en su JS inicial.
import { useChat } from '@ai-sdk/vue'
import type { DataPart } from '@json-render/vue'
import { generativeUiCatalog } from '#shared/generative-ui'

const SUGGESTIONS = ['Muéstrame el resumen de la semana', 'Necesito un formulario de petición de oración', 'Hola, ¿qué sabes hacer?']

const { messages, status, error, sendMessage, stop } = useChat({ transport: createDemoUiTransport() })
const input = ref('')
const busy = computed(() => status.value === 'submitted' || status.value === 'streaming')

async function send(text = input.value) {
  const prompt = text.trim()
  if (!prompt || busy.value) return
  input.value = ''
  await sendMessage({ text: prompt })
}

const partsOf = (parts: unknown[]) => parts as DataPart[]
const userText = (parts: { type: string, text?: string }[]) => parts.map(p => p.type === 'text' ? p.text : '').join('')
const isStreaming = (index: number) => busy.value && index === messages.value.length - 1

const systemPrompt = generativeUiCatalog.prompt({ mode: 'inline' })
const promptOpen = ref(false)
</script>

<template>
  <div class="flex flex-col gap-3">
    <ChatContainer class="h-[28rem] rounded-box border border-base-300 bg-base-200/50" label="Conversación con UI generativa">
      <ChatContainerContent class="gap-4 p-4">
        <p v-if="!messages.length" class="text-sm text-base-content/70">
          Pide un resumen de la semana o un formulario: la respuesta trae texto y una interfaz que se arma mientras llega.
        </p>
        <ChatMessage
          v-for="(message, index) in messages"
          :key="message.id"
          :class="{ 'justify-end': message.role === 'user' }"
        >
          <ChatMessageContent
            v-if="message.role === 'user'"
            :content="userText(message.parts)"
            class="max-w-[85%] bg-primary text-primary-content"
          />
          <template v-else>
            <ChatMessageAvatar alt="Asistente" fallback="IA" />
            <ChatGenerativeMessage :parts="partsOf(message.parts)" :streaming="isStreaming(index)" class="min-w-0 flex-1" />
          </template>
        </ChatMessage>
        <ChatMessage v-if="status === 'submitted'">
          <ChatMessageAvatar alt="Asistente" fallback="IA" />
          <ChatLoader variant="typing" label="El asistente está pensando" class="self-center" />
        </ChatMessage>
      </ChatContainerContent>
      <template #overlay>
        <div class="absolute bottom-3 right-3">
          <ChatScrollButton />
        </div>
      </template>
    </ChatContainer>

    <ChatSystemMessage v-if="error" variant="error" fill>No se pudo obtener la respuesta. Inténtalo de nuevo.</ChatSystemMessage>

    <div class="flex flex-wrap gap-2">
      <ChatPromptSuggestion v-for="text in SUGGESTIONS" :key="text" :text="text" :disabled="busy" @click="send(text)" />
    </div>

    <ChatPromptInput v-model="input" :loading="busy" @submit="send()">
      <ChatPromptInputTextarea label="Mensaje para la UI generativa" placeholder="Pide una interfaz…" />
      <ChatPromptInputActions class="justify-end pt-2">
        <ChatAction :tooltip="busy ? 'Detener' : 'Enviar'">
          <button v-if="busy" type="button" class="btn btn-primary btn-circle" aria-label="Detener" @click="stop()">
            <Icon name="lucide:square" class="size-4 fill-current" aria-hidden="true" />
          </button>
          <button v-else type="button" class="btn btn-primary btn-circle" aria-label="Enviar" :disabled="!input.trim()" @click="send()">
            <Icon name="lucide:arrow-up" class="size-5" aria-hidden="true" />
          </button>
        </ChatAction>
      </ChatPromptInputActions>
    </ChatPromptInput>

    <ChatSteps v-model:open="promptOpen">
      <ChatStepsTrigger icon="lucide:file-code">Prompt de sistema que genera el catálogo</ChatStepsTrigger>
      <ChatStepsContent>
        <ChatCodeBlock>
          <ChatCodeBlockGroup class="border-b border-base-300 py-1 pl-4 pr-1">
            <span class="font-mono text-xs text-base-content/70">generativeUiCatalog.prompt({ mode: 'inline' })</span>
            <ChatCodeBlockCopy :code="systemPrompt" />
          </ChatCodeBlockGroup>
          <div class="max-h-72 overflow-y-auto">
            <ChatCodeBlockCode v-if="promptOpen" :code="systemPrompt" language="markdown" />
          </div>
        </ChatCodeBlock>
      </ChatStepsContent>
    </ChatSteps>
  </div>
</template>
