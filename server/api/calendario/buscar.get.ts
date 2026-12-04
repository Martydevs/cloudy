// Busca días de trabajo por título en todas las fechas (change `search-redesign`): el panel de búsqueda en /calendario.
import { setResponseHeader } from 'h3'
import type { WorkDaySearchPage } from '#shared/types/api'
import { workDaySearchQuery } from '#shared/validation/calendar'

export default defineEventHandler(async (event): Promise<WorkDaySearchPage> => {
  requireRole(event, 'editor')
  const { q, cursor } = queryValid(event, workDaySearchQuery)
  setResponseHeader(event, 'Cache-Control', 'no-store')
  return searchWorkDays(q, cursor)
})
