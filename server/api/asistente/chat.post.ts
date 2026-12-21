// Envía un mensaje al asistente y transmite la respuesta (flujo de mensajes de UI del AI SDK). El navegador manda solo el
// mensaje nuevo (`threadId`, `messageId`, `text`, `webSearch`); el historial lo lee el servidor.
import { assistantChatInput } from '#shared/validation/assistant'

export default defineEventHandler(async (event) => {
  const { profile } = requireRole(event, 'editor')
  const input = await readValid(event, assistantChatInput)
  return replyInAssistantThread(event, profile, input)
})
