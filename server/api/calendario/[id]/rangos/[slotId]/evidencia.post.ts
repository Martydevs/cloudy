// Preparar la evidencia de un turno: asegura la carpeta del día en el drive (se crea la primera vez) y devuelve dónde y
// con qué nombre subir la foto. La foto se sube después con el flujo de subidas de siempre (`/api/uploads`): por aquí no
// pasa ningún binario. Solo quien está asignado al día.
export default defineEventHandler(async (event): Promise<{ folderId: string, fileName: string }> => {
  const { profile } = requireRole(event, 'editor')
  return ensureEvidenceFolder(paramId(event), paramId(event, 'slotId'), profile)
})
