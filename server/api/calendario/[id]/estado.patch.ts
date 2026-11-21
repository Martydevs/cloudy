// Iniciar el día: pone «En proceso» todos sus turnos que siguen sin iniciar (lo usa el formulario de edición). Solo quien
// está asignado al día, también si administra (`startWorkDay` lo comprueba en la misma escritura). Finalizar no se hace
// aquí: cada turno se finaliza con su foto (409 `evidence_required`).
import { workSlotStatusInput } from '#shared/validation/calendar'

export default defineEventHandler(async (event): Promise<{ id: string, status: 'in_progress' }> => {
  const { profile } = requireRole(event, 'editor')
  const id = paramId(event)
  const { status } = await readValid(event, workSlotStatusInput)
  if (status !== 'in_progress') throw dayFinishRefused()
  await startWorkDay(id, profile)
  return { id, status }
})
