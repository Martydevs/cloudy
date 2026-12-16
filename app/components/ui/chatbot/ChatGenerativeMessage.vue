<script setup lang="ts">
// Respuesta del asistente con UI generativa: las partes de un `UIMessage` del AI SDK (texto + partes `data-spec` que
// `pipeJsonRender` saca del bloque ```spec) se convierten con `useJsonRenderMessage` en texto (Markdown) y en un `Spec`, que
// pinta `ChatGenerativeUi` debajo. Los parches posteriores actualizan esa misma UI en su sitio.
// Arrastra json-render: cárgalo como `<LazyChatGenerativeMessage>` en la conversación.
import { useJsonRenderMessage } from '@json-render/vue'
import type { DataPart } from '@json-render/vue'

const props = withDefaults(defineProps<{
  parts: DataPart[]
  /** El mensaje todavía se está transmitiendo. */
  streaming?: boolean
}>(), { streaming: false })

const { spec, text, hasSpec } = useJsonRenderMessage(toRef(props, 'parts'))
</script>

<template>
  <div class="flex min-w-0 flex-col gap-3">
    <ChatMarkdown v-if="text" :content="text" />
    <ChatGenerativeUi v-if="hasSpec" :spec="spec" :loading="streaming" />
  </div>
</template>
