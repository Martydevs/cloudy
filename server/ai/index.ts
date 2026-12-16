// Única superficie pública de la capa de IA (research A10). Solo la importan las capas de aplicación como `#server/ai`:
// `server/utils/prayer-images.ts` (generar la imagen), `server/utils/prayer-transcripts.ts` (leer la foto) y
// `server/utils/assistant-chat.ts` (el chat del asistente); los demás archivos de `server/ai/` no se importan desde fuera
// de la carpeta.
export { generatePrayerImage } from './prayer-image/generate'
export type { GeneratePrayerImageOptions, PrayerImageErrorCode, PrayerImageResult } from './prayer-image/generate'
export { transcribePrayerPhoto } from './prayer-transcript/transcribe'
export type { PrayerPhotoInput, PrayerTranscriptErrorCode, PrayerTranscriptResult, TranscribePrayerPhotoOptions } from './prayer-transcript/transcribe'
export { PRAYER_PHOTO_MEDIA_TYPES } from './prayer-transcript/schemas'
export { streamAssistantReply } from './assistant/chat'
export type { AssistantReplyEnd, AssistantReplyErrorCode, StreamAssistantReplyOptions } from './assistant/chat'
export { ASSISTANT_TOOL_NAMES } from './assistant/tools'
export type { AssistantLookups, AssistantToolInput, AssistantToolName } from './assistant/tools'
export { resolveAssistantChatModel, resolvePrayerImageModel, resolvePrayerTranscriptModel } from './providers/openrouter'
