// Búsqueda por nombre (FR-012): ILIKE apoyado en los índices trigram; carpetas y archivos con su ruta. `type` es una
// lista de tipos (`folder` + categorías, change `search-redesign`): vacía = todo.
import { and, asc, eq, isNull, sql } from 'drizzle-orm'
import type { FileItem, FolderItem } from '#shared/types/api'
import { searchQuery } from '#shared/validation/files'
import { files, folders, profiles } from '../../db/schema'

interface SearchResult {
  folders: (FolderItem & { path: string[] })[]
  files: FileItem[]
  nextCursor: string | null
}

export default defineEventHandler(async (event): Promise<SearchResult> => {
  requireRole(event, 'editor')
  const { q, type, sort = 'name', dir = 'asc', cursor } = queryValid(event, searchQuery)
  const kinds = kindFilters(type)
  const db = useDb()

  const keyset = filesKeyset(sort, dir, cursor)
  const fileRows = await db
    .select({
      ...fileColumns,
      commentCount: commentCountSql(),
    })
    .from(files)
    .leftJoin(profiles, eq(files.uploadedBy, profiles.userId))
    .where(and(
      visibleFilesWhere(),
      textMatch(q, [files.name]),
      fileKindWhere(type),
      keyset.where,
    ))
    .orderBy(...keyset.orderBy)
    .limit(PAGE_SIZE)

  const folderRows = cursor || !kinds.includeFolders
    ? []
    : await db.select().from(folders)
        .where(and(isNull(folders.deletedAt), textMatch(q, [folders.name])))
        .orderBy(asc(sql`lower(${folders.name})`))
        .limit(20)

  // Rutas de todos los resultados en una sola consulta recursiva (sin N+1).
  const paths = await folderPaths([...fileRows.map(r => r.folderId), ...folderRows.map(r => r.parentId)])

  return {
    folders: folderRows.map(row => ({ ...toFolderItem(row), path: row.parentId ? paths.get(row.parentId) ?? [] : [] })),
    files: fileRows.map(row => toFileItem(row, {
      commentCount: row.commentCount,
      path: row.folderId ? paths.get(row.folderId) ?? [] : [],
    })),
    nextCursor: keyset.nextCursor(fileRows),
  }
})
