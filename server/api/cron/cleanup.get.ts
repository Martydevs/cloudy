// Limpieza diaria (Vercel Cron, FR-020, FR-036, R8): papelera vencida, envíos caducados, subidas huérfanas y ventanas de rate limit.
import { and, eq, inArray, lt, sql } from 'drizzle-orm'
import { SUBMISSION_TTL_DAYS, TRASH_RETENTION_DAYS, UPLOAD_ORPHAN_HOURS } from '#shared/constants/files'
import { files, guestSubmissionFiles, guestSubmissions, rateLimits, songs, youtubeVideos } from '../../db/schema'
import { deleteMany } from '../../utils/storage'

const BATCH = 500

export interface CleanupReport {
  purgedTrash: number
  expiredSubmissions: number
  orphanUploads: number
  rateLimitRows: number
  /** Videos de YouTube sin historial ni listas (feature 005). */
  orphanVideos: number
  /** Canciones sin historial ni colecciones y sin cambios en 30 días (feature 006). */
  orphanSongs: number
  /** Imágenes de peticiones de más de 30 días que no están en ninguna colección (feature 007). */
  expiredPrayerImages: number
  /** Generaciones de Peticiones de más de 30 días sin imágenes (enmienda «Página de generación»). */
  emptyPrayerGenerations: number
  /** Chats del asistente sin mensajes en 30 días (change `assistant-chat-foundation`). */
  inactiveAssistantThreads: number
}

export default defineEventHandler(async (event): Promise<CleanupReport> => {
  requireCron(event)
  const db = useDb()
  const now = Date.now()
  const report: CleanupReport = { purgedTrash: 0, expiredSubmissions: 0, orphanUploads: 0, rateLimitRows: 0, orphanVideos: 0, orphanSongs: 0, expiredPrayerImages: 0, emptyPrayerGenerations: 0, inactiveAssistantThreads: 0 }

  // 0. Raíces con más de 30 días en la papelera: filas y objetos, en lotes de 500.
  report.purgedTrash = await purgeAll(new Date(now - TRASH_RETENTION_DAYS * 86_400_000))

  // 1. Envíos pendientes de más de 7 días: se marcan `expired` y se borran sus objetos y archivos.
  const expiryLimit = new Date(now - SUBMISSION_TTL_DAYS * 86_400_000)
  for (;;) {
    const expired = await db.update(guestSubmissions)
      .set({ status: 'expired' })
      .where(sql`${guestSubmissions.id} IN (
        SELECT id FROM guest_submissions WHERE status = 'pending' AND created_at < ${expiryLimit.toISOString()}::timestamptz LIMIT ${BATCH}
      )`)
      .returning({ id: guestSubmissions.id })
    if (expired.length === 0) break
    const ids = expired.map(r => r.id)
    const objects = await db.select({ storageKey: guestSubmissionFiles.storageKey, previewKey: guestSubmissionFiles.previewKey })
      .from(guestSubmissionFiles)
      .where(inArray(guestSubmissionFiles.submissionId, ids))
    await deleteMany(objects.flatMap(o => [o.storageKey, o.previewKey ?? '']))
    await db.delete(guestSubmissionFiles).where(inArray(guestSubmissionFiles.submissionId, ids))
    report.expiredSubmissions += ids.length
    if (expired.length < BATCH) break
  }

  // 2. Subidas del equipo que nunca se completaron (más de 24 h en `uploading`).
  const orphanLimit = new Date(now - UPLOAD_ORPHAN_HOURS * 3_600_000)
  for (;;) {
    const orphans = await db.select({ id: files.id, storageKey: files.storageKey }).from(files)
      .where(and(eq(files.uploadStatus, 'uploading'), lt(files.createdAt, orphanLimit)))
      .limit(BATCH)
    if (orphans.length === 0) break
    await deleteMany(orphans.flatMap(o => [o.storageKey, thumbKeyFor(o.id)]))
    await db.delete(files).where(inArray(files.id, orphans.map(o => o.id)))
    report.orphanUploads += orphans.length
    if (orphans.length < BATCH) break
  }

  // 3. Archivos de invitados en `uploading` de envíos con más de 24 h (la tabla no tiene created_at propio).
  for (;;) {
    const orphans = await db.select({ id: guestSubmissionFiles.id, storageKey: guestSubmissionFiles.storageKey })
      .from(guestSubmissionFiles)
      .innerJoin(guestSubmissions, eq(guestSubmissionFiles.submissionId, guestSubmissions.id))
      .where(and(eq(guestSubmissionFiles.uploadStatus, 'uploading'), lt(guestSubmissions.createdAt, orphanLimit)))
      .limit(BATCH)
    if (orphans.length === 0) break
    await deleteMany(orphans.map(o => o.storageKey))
    await db.delete(guestSubmissionFiles).where(inArray(guestSubmissionFiles.id, orphans.map(o => o.id)))
    report.orphanUploads += orphans.length
    if (orphans.length < BATCH) break
  }
  // Envíos pendientes que quedaron sin ningún archivo (el invitado nunca cerró la subida) se borran.
  await db.delete(guestSubmissions).where(and(
    eq(guestSubmissions.status, 'pending'),
    sql`${guestSubmissions.completedAt} IS NULL`,
    lt(guestSubmissions.createdAt, orphanLimit),
    sql`NOT EXISTS (SELECT 1 FROM guest_submission_files f WHERE f.submission_id = ${guestSubmissions.id})`,
  ))

  // 4. Ventanas de rate limit de más de un día.
  const rate = await db.delete(rateLimits)
    .where(lt(rateLimits.windowStart, new Date(now - 86_400_000)))
    .returning({ key: rateLimits.key })
  report.rateLimitRows = rate.length

  // 5. Videos de YouTube huérfanos (feature 005): fuera del historial, en ninguna lista, sin descarga guardada y sin cambios en 24 h.
  for (;;) {
    const orphans = await db.delete(youtubeVideos)
      .where(sql`${youtubeVideos.videoId} IN (
        SELECT v.video_id FROM youtube_videos v
        WHERE v.last_viewed_at IS NULL
          AND v.updated_at < now() - interval '24 hours'
          AND NOT EXISTS (SELECT 1 FROM youtube_playlist_items i WHERE i.video_id = v.video_id)
          AND NOT EXISTS (SELECT 1 FROM youtube_downloads d WHERE d.video_id = v.video_id)
        LIMIT ${BATCH}
      )`)
      .returning({ videoId: youtubeVideos.videoId })
    report.orphanVideos += orphans.length
    if (orphans.length < BATCH) break
  }

  // 6. Canciones huérfanas (feature 006, FR-034, research D13): fuera del historial, en ninguna colección y sin cambios en 30
  // días. La letra guardada evita volver a pedirla al servicio: se conserva más que los videos.
  for (;;) {
    const orphans = await db.delete(songs)
      .where(sql`${songs.id} IN (
        SELECT s.id FROM songs s
        WHERE s.last_viewed_at IS NULL
          AND s.updated_at < now() - interval '30 days'
          AND NOT EXISTS (SELECT 1 FROM song_collection_items i WHERE i.song_id = s.id)
        LIMIT ${BATCH}
      )`)
      .returning({ id: songs.id })
    report.orphanSongs += orphans.length
    if (orphans.length < BATCH) break
  }

  // 7. Imágenes de peticiones generadas hace más de 30 días y en ninguna colección (feature 007): filas y objetos, en lotes
  // de 500. Las colecciones son lo que el equipo conserva.
  report.expiredPrayerImages = await purgeExpiredPrayerImages()

  // 8. Generaciones de Peticiones de más de 30 días que se quedaron sin imágenes (vencieron en el paso 7 o se eliminaron):
  // en lotes de 500. Va después del paso 7 para recoger las que acaba de vaciar.
  report.emptyPrayerGenerations = await purgeEmptyPrayerGenerations()

  // 9. Chats del asistente sin mensajes en 30 días, en lotes de 500 (mensajes y valoraciones por cascada).
  report.inactiveAssistantThreads = await purgeInactiveAssistantThreads()

  return report
})
