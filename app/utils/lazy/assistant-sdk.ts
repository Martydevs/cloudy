// Lo único del AI SDK que usa el navegador (change `assistant-chat-foundation`, D8): el `Chat` de Vue y su transporte.
// `useAssistantChat` carga este archivo con `import()` en el primer envío. Las reexportaciones son estáticas a propósito:
// con `import('ai')` directo el empaquetador no puede saber qué se usa y manda el paquete entero (también `streamText` y
// el resto de la API del servidor); así solo viaja lo que alcanzan estas dos clases. Vive en una subcarpeta de `utils`
// para que Nuxt no lo autoimporte: nadie más debe importarlo (`architecture.spec.ts`).
export { Chat } from '@ai-sdk/vue'
export { DefaultChatTransport } from 'ai'
