// Cambiar el estado de un turno (un rango de hora): «En proceso», o «Finalizado» con su foto de evidencia (`fileId`). Solo
// quien está asignado al día, también si administra: 403 `not_assigned`. Sin foto, 409 `evidence_required`; con una foto
// que no sirve, 409 `evidence_invalid`. `setWorkSlotStatus` lo comprueba todo en la misma escritura.
import type { WorkSlotTargetStatus } from '#shared/constants/calendar'
import { workSlotStatusInput } from '#shared/validation/calendar'

export default defineEventHandler(async (event): Promise<{ id: string, slotId: string, status: WorkSlotTargetStatus }> => {
  const { profile } = requireRole(event, 'editor')
  const id = paramId(event)
  const slotId = paramId(event, 'slotId')
  const input = await readValid(event, workSlotStatusInput)
  await setWorkSlotStatus(id, slotId, input, profile)
  return { id, slotId, status: input.status }
})
