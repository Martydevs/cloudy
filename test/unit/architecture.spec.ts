// Reglas de capas (Constitución IV): la IA solo se usa por su superficie pública y solo desde su capa de
// aplicación; el SQL de cada feature vive donde le toca; los endpoints no lo tocan; `@vercel/functions` solo
// desde `background.ts`. Lee los fuentes reales.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, posix, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const SOURCE_DIRS = ['server', 'app', 'shared']

/** Fuentes `.ts`/`.vue` del producto, con rutas relativas a la raíz y separadas por `/`. */
function sources(): { path: string, code: string }[] {
  return SOURCE_DIRS.flatMap(dir => readdirSync(join(ROOT, dir), { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile() && /\.(ts|vue)$/.test(entry.name))
    .map((entry) => {
      const full = join(entry.parentPath, entry.name)
      return { path: relative(ROOT, full).split(sep).join('/'), code: readFileSync(full, 'utf8') }
    }))
}

/** Especificadores de `import … from '…'`, `import '…'`, `export … from '…'` e `import('…')` de un archivo. */
function imports(code: string): string[] {
  return [...code.matchAll(/(?:from\s+|import\s*\(\s*|^\s*import\s+)['"]([^'"]+)['"]/gm)].map(m => m[1]!)
}

/** Ruta de destino de un import desde `from` (relativa a la raíz), o el especificador si es de un paquete. */
function target(from: string, spec: string): string {
  if (spec.startsWith('.')) return posix.normalize(posix.join(posix.dirname(from), spec))
  if (spec.startsWith('#server/')) return `server/${spec.slice('#server/'.length)}`
  if (spec === '#server/ai' || spec === '#server') return spec.replace('#server', 'server')
  if (spec.startsWith('~~/')) return spec.slice(3)
  return spec
}

const inAi = (path: string) => /^server\/ai(\/|$)/.test(path)
const touchesAi = (from: string, spec: string) => spec === '#server/ai' || inAi(target(from, spec))

const files = sources()

describe('arquitectura de las capas', () => {
  it('resuelve los imports relativos y con alias', () => {
    expect(touchesAi('server/api/files/x.ts', '../../ai/index')).toBe(true)
    expect(touchesAi('server/utils/x.ts', '#server/ai/prayer-image/generate')).toBe(true)
    expect(touchesAi('server/utils/x.ts', '#server/ai')).toBe(true)
    expect(touchesAi('server/utils/x.ts', './storage')).toBe(false)
    expect(target('server/ai/prayer-image/generate.ts', '../errors')).toBe('server/ai/errors')
  })

  it('encuentra los fuentes', () => {
    expect(files.length).toBeGreaterThan(100)
    expect(files.map(f => f.path)).toContain('server/ai/index.ts')
  })

  // Casos de uso de IA: generar la imagen de peticiones (prayer-images.ts), leer la foto (prayer-transcripts.ts) y el chat
  // del asistente (assistant-chat.ts).
  const AI_IMPORTERS = ['server/utils/prayer-images.ts', 'server/utils/prayer-transcripts.ts', 'server/utils/assistant-chat.ts']

  it('fuera de server/ai solo las capas de aplicación de cada caso de uso importan la IA, y solo como #server/ai', () => {
    const offenders = files
      .filter(f => !inAi(f.path))
      .flatMap(f => imports(f.code)
        .filter(spec => touchesAi(f.path, spec))
        .filter(spec => !(AI_IMPORTERS.includes(f.path) && spec === '#server/ai'))
        .map(spec => `${f.path} → ${spec}`))
    expect(offenders).toEqual([])
    for (const path of AI_IMPORTERS) expect(imports(files.find(f => f.path === path)!.code), path).toContain('#server/ai')
  })

  it('ni app/, ni shared/, ni los endpoints importan la capa de aplicación de peticiones (feature 007)', () => {
    const offenders = files
      .filter(f => f.path.startsWith('app/') || f.path.startsWith('shared/') || f.path.startsWith('server/api/'))
      .flatMap(f => imports(f.code).filter(spec => /server\/utils\/prayer-(images|transcripts)/.test(target(f.path, spec))).map(spec => `${f.path} → ${spec}`))
    expect(offenders).toEqual([])
    // El SQL de la feature vive solo en prayer-requests.ts, prayer-gallery.ts y prayer-collections.ts: los endpoints de
    // Peticiones no tocan drizzle.
    const endpoints = files.filter(f => f.path.startsWith('server/api/peticiones/'))
    expect(endpoints.length).toBeGreaterThan(0)
    expect(endpoints.filter(f => imports(f.code).some(spec => spec.startsWith('drizzle-orm') || spec.includes('db/schema'))).map(f => f.path)).toEqual([])
  })

  it('el SQL de las tablas de Peticiones solo vive en sus tres capas (más la limpieza diaria, que las llama)', () => {
    const PRAYER_SQL = ['server/utils/prayer-requests.ts', 'server/utils/prayer-gallery.ts', 'server/utils/prayer-collections.ts']
    const tables = /\b(prayerImages|prayerImageCollections|prayerImageCollectionItems)\b|\bprayer_image/
    const users = files
      .filter(f => (f.path.startsWith('server/') || f.path.startsWith('app/') || f.path.startsWith('shared/')) && f.path !== 'server/db/schema.ts')
      .filter(f => tables.test(f.code))
      .map(f => f.path)
      .sort()
    expect(users).toEqual(PRAYER_SQL.filter(path => path !== 'server/utils/prayer-requests.ts').sort())
    // La subida de la imagen generada pasa solo por la frontera de storage, desde la capa del historial; la otra subida
    // del servidor es la copia de la plantilla (`prayer-template.ts`).
    const putters = files.filter(f => /\bputObject\(/.test(f.code)).map(f => f.path).sort()
    expect(putters).toEqual(['server/utils/prayer-gallery.ts', 'server/utils/prayer-template.ts', 'server/utils/storage.ts'])
  })

  it('las peticiones usadas solo se escriben al guardar la imagen (prayer-gallery.ts) y solo se leen en el listado (prayer-requests.ts)', () => {
    const withoutComments = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
    const users = files
      .filter(f => f.path !== 'server/db/schema.ts' && !f.path.startsWith('test/'))
      .filter(f => /\bprayerRequestUsage\b|\bprayer_request_usage\b/.test(withoutComments(f.code)))
      .map(f => f.path)
      .sort()
    expect(users).toEqual(['server/utils/prayer-gallery.ts', 'server/utils/prayer-requests.ts'])
  })

  it('el SQL de las transcripciones solo vive en prayer-transcripts.ts', () => {
    const withoutComments = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
    const users = files
      .filter(f => f.path !== 'server/db/schema.ts')
      .filter(f => /\bprayerTranscripts\b|\bprayer_transcripts\b/.test(withoutComments(f.code)))
      .map(f => f.path)
    expect(users).toEqual(['server/utils/prayer-transcripts.ts'])
  })

  it('las fotos de los invitados solo se firman para leerlas: la generación de imágenes no firma ni manda ninguna', () => {
    const code = (path: string) => files.find(f => f.path === path)!.code
    expect(code('server/utils/prayer-images.ts')).not.toMatch(/presignGet|photoSource/)
    expect(code('server/ai/prayer-image/generate.ts')).not.toMatch(/new URL\(|type: 'file' as const/)
    // La única URL que se firma para la generación es la de la copia de la plantilla, y esa capa no conoce las peticiones:
    // ni la base de datos ni las fotos.
    const template = code('server/utils/prayer-template.ts')
    expect(template).toMatch(/presignGet\(objectKey/)
    expect(template).not.toMatch(/useDb\(|db\/schema|drizzle-orm|storageKey|previewKey|prayer-requests|photoSource/)
    expect(code('server/utils/prayer-transcripts.ts')).toMatch(/presignGet\(/)
  })

  it('server/ai/prayer-image y server/ai/prayer-transcript existen dentro de la frontera', () => {
    expect(files.map(f => f.path)).toEqual(expect.arrayContaining([
      'server/ai/prayer-image/generate.ts', 'server/ai/prayer-image/prompt.ts',
      'server/ai/prayer-transcript/transcribe.ts', 'server/ai/prayer-transcript/prompt.ts',
    ]))
  })

  it('el asistente: sus consultas no importan la IA ni la base directamente, sus herramientas son las siete de solo lectura y no hay ninguna de Peticiones, invitados ni archivos', () => {
    const lookups = files.find(f => f.path === 'server/utils/assistant-lookups.ts')!.code
    expect(imports(lookups).filter(spec => touchesAi('server/utils/assistant-lookups.ts', spec))).toEqual([])
    const code = lookups.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
    expect(code).not.toMatch(/db\/schema|drizzle-orm|presign|storageKey|email|prayer|guest|peticion/i)
    const tools = files.find(f => f.path === 'server/ai/assistant/tools.ts')!.code
    const names = [...tools.matchAll(/^ {2}(\w+): z\.object/gm)].map(m => m[1])
    expect(names).toEqual([
      'consultarCalendario', 'buscarCanciones', 'listarColeccionesDeCanciones', 'buscarSonidos', 'listarPacksDeSonidos', 'buscarVideos', 'listarPlaylistsDeYoutube',
    ])
    // El chat nunca nombra un modelo: solo el preset.
    expect(files.find(f => f.path === 'server/ai/providers/openrouter.ts')!.code).toContain(`'@preset/cloudy-assistant'`)
    expect(files.find(f => f.path === 'server/ai/assistant/chat.ts')!.code).not.toMatch(/['"][\w-]+\/[\w.-]+['"]/)
  })

  it('server/ai no importa la base de datos, server/utils ni h3', () => {
    const offenders = files
      .filter(f => inAi(f.path))
      .flatMap(f => imports(f.code)
        .filter((spec) => {
          const to = target(f.path, spec)
          return spec === 'h3' || (to.startsWith('server/') && !inAi(to))
        })
        .map(spec => `${f.path} → ${spec}`))
    expect(offenders).toEqual([])
  })

  it('la lectura de texto de imágenes quedó retirada por completo', () => {
    const gone = ['extractImageText', 'readSubmissionImages', 'readFileImage', 'claimImageText', 'saveImageTextResult', 'editImageTextQuery', 'toImageText', 'createProviderBreaker']
    const offenders = files
      .flatMap(f => gone.filter(name => new RegExp(`\\b${name}\\b`).test(f.code)).map(name => `${f.path} usa ${name}`))
    expect(offenders).toEqual([])
  })

  it('@vercel/functions solo aparece en server/utils/background.ts', () => {
    const users = files.filter(f => imports(f.code).some(spec => spec.startsWith('@vercel/functions'))).map(f => f.path)
    expect(users).toEqual(['server/utils/background.ts'])
  })

  it('los formularios validan solo con useFormSchema (esquemas zod): nada en app/ usa useRegle ni useRegleSchema directo', () => {
    // Los de Regle arrancarían con los modificadores por defecto (errores mientras se escribe) y sin esquemas zod.
    const direct = /\b(useRegle|useRegleSchema|inferRules)\b/
    const offenders = files
      .filter(f => f.path.startsWith('app/') && f.path !== 'app/utils/form-schema.ts')
      .filter(f => direct.test(f.code))
      .map(f => f.path)
    expect(offenders).toEqual([])
    // El único punto que toca la API de Regle es el que fija la configuración de todos los formularios.
    expect(files.find(f => f.path === 'app/utils/form-schema.ts')!.code).toMatch(/defineRegleSchemaConfig[\s\S]*from '@regle\/schemas'|from '@regle\/schemas'[\s\S]*defineRegleSchemaConfig/)
  })

  it('ninguna regla de @regle/rules en app/: los esquemas viven en app/utils/form-schemas.ts', () => {
    expect(files.filter(f => f.path.startsWith('app/') && imports(f.code).includes('@regle/rules')).map(f => f.path)).toEqual([])
  })

  // Feature 005 (research D1): una sola puerta al servicio de descargas; la clave nunca llega al cliente.
  const BOUNDARY = 'server/utils/cloudy-api.ts'

  it('solo server/utils/cloudy-api.ts lee cloudyApiUrl y cloudyApiKey', () => {
    const offenders = files
      .filter(f => f.path !== BOUNDARY && /\bcloudyApi(Url|Key)\b/.test(f.code))
      .map(f => f.path)
    expect(offenders).toEqual([])
    expect(files.find(f => f.path === BOUNDARY)!.code).toMatch(/cloudyApiKey/)
  })

  it('nada de app/ ni shared/ importa la frontera del servicio', () => {
    const offenders = files
      .filter(f => f.path.startsWith('app/') || f.path.startsWith('shared/'))
      .flatMap(f => imports(f.code).filter(spec => /server\/utils\/cloudy-api/.test(target(f.path, spec))).map(spec => `${f.path} → ${spec}`))
    expect(offenders).toEqual([])
  })

  it('los endpoints de YouTube no llaman a fetch: usan las funciones de la frontera', () => {
    const youtube = files.filter(f => f.path.startsWith('server/api/youtube/'))
    expect(youtube.length).toBeGreaterThan(0)
    const offenders = youtube.filter(f => /\b(\$?fetch|ofetch)\s*\(/.test(f.code)).map(f => f.path)
    expect(offenders).toEqual([])
    // En server/, solo la frontera habla con el servicio: `/api/videos…`, `/api/jobs…` o `/healthz`.
    const callers = files
      .filter(f => f.path.startsWith('server/') && /['"`]\/(api\/(videos|jobs)|healthz)/.test(f.code))
      .map(f => f.path)
    expect(callers).toEqual([BOUNDARY])
    // Y la frontera ya no usa las rutas versionadas que el servicio quitó (`/v1/…`, `/v2/…` responden 404).
    const boundary = files.find(f => f.path === BOUNDARY)!.code
    expect(boundary).toMatch(/['"`]\/api\/jobs/)
    expect(boundary).not.toMatch(/['"`]\/(v[12]|\$\{\w+\})\/(videos|jobs|lyrics)/)
  })

  // Canciones: la letra la obtiene `cloudy-api` (`extractLyrics`); Apify ya no existe en el proyecto y el HTML de la
  // presentación se reconstruye con funciones puras.
  const PARSER = 'server/utils/lyrics-parser.ts'

  it('nada importa apify-client ni lee configuración de Apify, y el paquete no está instalado', () => {
    const importers = files.filter(f => imports(f.code).some(spec => spec === 'apify-client' || spec.startsWith('apify-client/'))).map(f => f.path)
    expect(importers).toEqual([])
    const readers = files.filter(f => /\bapify(ApiKey|BaseUrl)\b|NUXT_APIFY_/i.test(f.code)).map(f => f.path)
    expect(readers).toEqual([])
    expect(readFileSync(join(ROOT, 'nuxt.config.ts'), 'utf8')).not.toMatch(/apify/i)
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { dependencies?: Record<string, string>, devDependencies?: Record<string, string> }
    expect(Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).filter(name => /apify/i.test(name))).toEqual([])
  })

  it('nada en app/, server/ ni shared/ habla de «crawl»: la letra se obtiene (fetch)', () => {
    expect(files.filter(f => /crawl/i.test(f.code) || /crawl/i.test(f.path)).map(f => f.path)).toEqual([])
    const constants = files.find(f => f.path === 'shared/constants/songs.ts')!.code
    const codes = constants.slice(constants.indexOf('SONG_ERROR_CODES: readonly'), constants.indexOf('SongUrlReason'))
    expect(codes).toContain('\'fetch_failed\'')
    expect(codes).not.toContain('crawl_failed')
  })

  it('las funciones de la letra guardada no tocan la red ni la configuración', () => {
    const parser = files.find(f => f.path === PARSER)!
    expect(parser).toBeDefined()
    expect(imports(parser.code)).toEqual([])
    expect(parser.code).not.toMatch(/\buseRuntimeConfig\b|\b\$?fetch\s*\(/)
  })

  it('los endpoints de Canciones no llaman a fetch: usan extractLyrics y createLyricsPptx', () => {
    const songs = files.filter(f => f.path.startsWith('server/api/songs/'))
    expect(songs.length).toBeGreaterThan(0)
    const offenders = songs.filter(f => /\b(\$?fetch|ofetch)\s*\(/.test(f.code)).map(f => f.path)
    expect(offenders).toEqual([])
    // En server/, solo la frontera de cloudy-api habla con el servicio de letras y presentaciones.
    const callers = files.filter(f => f.path.startsWith('server/') && /['"`]\/api\/lyrics/.test(f.code)).map(f => f.path)
    expect(callers).toEqual([BOUNDARY])
    expect(files.find(f => f.path === BOUNDARY)!.code).toMatch(/['"`]\/api\/lyrics\/extract['"`]/)
    // Obtener y volver a obtener la letra pasan por la frontera.
    for (const path of ['server/api/songs/fetch.post.ts', 'server/api/songs/[id]/refresh.post.ts']) {
      expect(files.find(f => f.path === path)!.code).toMatch(/\bextractLyrics\(/)
    }
  })

  // Calendario de días de trabajo: SVAR detrás de un solo componente y el SQL en sus dos capas.
  it('solo WorkCalendar.vue importa @svar-ui/* (el calendario se puede cambiar tocando un archivo)', () => {
    const users = files.filter(f => imports(f.code).some(spec => spec.startsWith('@svar-ui/'))).map(f => f.path)
    expect(users).toEqual(['app/components/calendar/WorkCalendar.vue'])
    // Su CSS viaja con ese componente (el chunk de /calendario), no en el CSS global.
    expect(readFileSync(join(ROOT, 'nuxt.config.ts'), 'utf8')).not.toMatch(/svar/i)
  })

  it('el SQL de las tablas work_* solo vive en work-days.ts y work-day-materials.ts; los endpoints del calendario no tocan drizzle', () => {
    const withoutComments = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
    const tables = /\b(workDays|workDaySlots|workDayMembers|workDayMaterials)\b|\bwork_day(s|_slots|_members|_materials)\b/
    const users = files
      .filter(f => f.path !== 'server/db/schema.ts')
      .filter(f => tables.test(withoutComments(f.code)))
      .map(f => f.path)
      .sort()
    expect(users).toEqual(['server/utils/work-day-materials.ts', 'server/utils/work-days.ts'])
    const endpoints = files.filter(f => f.path.startsWith('server/api/calendario/'))
    expect(endpoints).toHaveLength(10)
    expect(endpoints.filter(f => imports(f.code).some(spec => spec.startsWith('drizzle-orm') || spec.includes('db/schema'))).map(f => f.path)).toEqual([])
  })

  // Panel de sonidos: el SQL de cada tabla en su capa y los endpoints sin drizzle.
  it('el SQL de sounds y sound_favorites solo vive en sounds.ts; el de los packs en sound-collections.ts (y el material del calendario los lee); los endpoints del soundboard no tocan drizzle', () => {
    const withoutComments = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
    const usersOf = (tables: RegExp) => files
      .filter(f => f.path !== 'server/db/schema.ts')
      .filter(f => tables.test(withoutComments(f.code)))
      .map(f => f.path)
      .sort()
    expect(usersOf(/\bsoundFavorites\b|\bsound_favorites\b/)).toEqual(['server/utils/sounds.ts'])
    expect(usersOf(/\b(soundCollections|soundCollectionItems)\b|\bsound_collection(s|_items)\b/))
      .toEqual(['server/utils/sound-collections.ts', 'server/utils/work-day-materials.ts'])
    expect(usersOf(/\bsounds\b\s*[,.)]|\bFROM sounds\b|\bINTO sounds\b|\bJOIN sounds\b/i).filter(path => path.startsWith('server/')))
      .toEqual(['server/utils/sound-collections.ts', 'server/utils/sounds.ts', 'server/utils/work-day-materials.ts'])
    const endpoints = files.filter(f => f.path.startsWith('server/api/soundboard/'))
    expect(endpoints).toHaveLength(14)
    expect(endpoints.filter(f => imports(f.code).some(spec => spec.startsWith('drizzle-orm') || spec.includes('db/schema'))).map(f => f.path)).toEqual([])
  })

  // Asistente: los chats son privados y su SQL vive en un solo archivo, que filtra por dueño en cada sentencia.
  it('el SQL de assistant_threads, assistant_messages y assistant_feedback solo vive en assistant-threads.ts; los endpoints del asistente no tocan drizzle', () => {
    const withoutComments = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
    const tables = /\b(assistantThreads|assistantMessages|assistantFeedback)\b|\bassistant_(threads|messages|feedback)\b/
    const users = files
      .filter(f => f.path !== 'server/db/schema.ts')
      .filter(f => tables.test(withoutComments(f.code)))
      .map(f => f.path)
      .sort()
    expect(users).toEqual(['server/utils/assistant-threads.ts'])
    const endpoints = files.filter(f => f.path.startsWith('server/api/asistente/'))
    expect(endpoints.filter(f => imports(f.code).some(spec => spec.startsWith('drizzle-orm') || spec.includes('db/schema'))).map(f => f.path)).toEqual([])
  })

  it('howler solo se carga con import() dinámico desde app/utils/sound-engine.ts', () => {
    const users = files.filter(f => imports(f.code).some(spec => spec === 'howler' || spec.startsWith('howler/'))).map(f => f.path)
    expect(users).toEqual(['app/utils/sound-engine.ts'])
    expect(files.find(f => f.path === 'app/utils/sound-engine.ts')!.code).not.toMatch(/^import[^\n]+['"]howler['"]/m)
  })

  it('marked y dompurify solo se cargan con import() dinámico desde app/utils/markdown.ts, y shiki desde app/utils/code-highlight.ts', () => {
    const usersOf = (pkg: string) => files.filter(f => imports(f.code).some(spec => spec === pkg || spec.startsWith(`${pkg}/`))).map(f => f.path)
    expect(usersOf('marked')).toEqual(['app/utils/markdown.ts'])
    expect(usersOf('dompurify')).toEqual(['app/utils/markdown.ts'])
    expect(usersOf('shiki')).toEqual(['app/utils/code-highlight.ts'])
    expect(files.find(f => f.path === 'app/utils/markdown.ts')!.code).not.toMatch(/^import[^\n]+['"](marked|dompurify)['"]/m)
    expect(files.find(f => f.path === 'app/utils/code-highlight.ts')!.code).not.toMatch(/^import[^\n]+['"]shiki(\/[^'"]*)?['"]/m)
  })

  it('json-render se usa en los componentes y utilidades de UI generativa, fuera de las rutas', () => {
    const users = files.filter(f => imports(f.code).some(spec => spec.startsWith('@json-render/'))).map(f => f.path).sort()
    expect(users).toEqual([
      'app/components/ui/chatbot/ChatGenerativeMessage.vue',
      'app/components/ui/chatbot/ChatGenerativeUi.vue',
      'app/utils/generative-ui.ts',
      'shared/generative-ui.ts',
    ])
  })

  it('el AI SDK del navegador entra por utils/lazy/assistant-sdk.ts, que solo carga useAssistantChat con import()', () => {
    const SDK = 'app/utils/lazy/assistant-sdk.ts'
    const CHAT = 'app/composables/useAssistantChat.ts'
    const valueImports = (code: string) => /^(?:import|export) (?!type)[^\n]+['"](@ai-sdk\/vue|ai)['"]/m.test(code)
    // Solo ese archivo importa valores de `@ai-sdk/vue` o de `ai` en `app/` (los demás, como mucho, tipos).
    expect(files.filter(f => f.path.startsWith('app/') && valueImports(f.code)).map(f => f.path)).toEqual([SDK])
    // Reexporta dos nombres, sin `*`: con el paquete entero el empaquetador no podría quitar lo que no se usa.
    const sdk = files.find(f => f.path === SDK)!.code
    expect(sdk).toMatch(/^export \{ Chat \} from '@ai-sdk\/vue'$/m)
    expect(sdk).toMatch(/^export \{ DefaultChatTransport \} from 'ai'$/m)
    expect(sdk).not.toMatch(/export \*/)
    // Y solo lo carga el chat, con `import()`: nunca en el JS inicial de una ruta.
    const loaders = files.filter(f => f.path !== SDK && /lazy\/assistant-sdk/.test(f.code.replace(/\/\/.*$/gm, ''))).map(f => f.path)
    expect(loaders).toEqual([CHAT])
    const chat = files.find(f => f.path === CHAT)!.code
    expect(chat).toMatch(/import\('~\/utils\/lazy\/assistant-sdk'\)/)
    expect(chat).not.toMatch(/^import (?!type)[^\n]+lazy\/assistant-sdk/m)
  })

  it('la UI generativa (json-render) no se usa desde páginas, layouts ni componentes del asistente', () => {
    const product = files.filter(f => /^app\/(pages|layouts|components\/assistant)\//.test(f.path))
    expect(product.filter(f => /ChatGenerative|generative-ui|@json-render\//.test(f.code)).map(f => f.path)).toEqual([])
  })

  it('el catálogo temporal del asistente y sus archivos exclusivos quedan fuera de la aplicación', () => {
    const retired = [
      'app/pages/storybook/asistente.vue',
      'app/components/assistant/AssistantStory.vue',
      'app/components/assistant/AssistantGenerativeUiStory.vue',
      'app/utils/generative-ui-demo.ts',
      'app/components/ui/chatbot/ChatResponseStream.vue',
      'app/components/ui/chatbot/ChatFeedbackBar.vue',
      'app/composables/useTextStream.ts',
    ]
    expect(retired.filter(path => existsSync(join(ROOT, path)))).toEqual([])
  })

  it('heic-to solo se carga con import() dinámico desde app/utils/heic-to-jpeg.ts', () => {
    const users = files.filter(f => imports(f.code).includes('heic-to')).map(f => f.path)
    expect(users).toEqual(['app/utils/heic-to-jpeg.ts'])
    expect(files.find(f => f.path === 'app/utils/heic-to-jpeg.ts')!.code).not.toMatch(/^import[^\n]+['"]heic-to['"]/m)
  })

  it('las HEIC se convierten a JPEG al subir: no queda la copia de vista previa ni los nombres de la lectura de texto', () => {
    const gone = [
      'checkTextSourceCopy', 'textSourceKeyFor', 'withTextSource', 'textSourceUploadUrl', 'textSourceKey', 'text_source_key', 'isImageTextEligible', 'MAX_IMAGE_TEXT_BYTES', 'makeTextSourceCopy', 'uploadTextSourceCopy',
      'checkPreviewCopy', 'previewKeyFor', 'withPreview', 'previewUploadUrl', 'isPreviewEligible', 'MAX_PREVIEW_BYTES', 'makePreviewCopy', 'uploadPreviewCopy', 'shouldMakePreview',
    ]
    const offenders = files
      .flatMap(f => gone.filter(name => new RegExp(`\\b${name}\\b`).test(f.code)).map(name => `${f.path} usa ${name}`))
    expect(offenders).toEqual([])
  })
})

describe('estilos globales', () => {
  // happy-dom no calcula el CSS de daisyUI: lo único que se puede vigilar sin navegador es que la regla exista,
  // y en `utilities` (daisyUI vive en `utilities.daisyui.l1.l2.l3`; en `components` o `base` perdería).
  it('los ítems de .menu se centran en vertical (daisyUI los alinea arriba) desde la capa utilities', () => {
    const css = readFileSync(join(ROOT, 'app/assets/css/globals.css'), 'utf8')
    expect(css).toMatch(/@layer utilities\s*\{\s*\.menu :where\(li:not\(\.menu-title\) > :not\(ul, menu, details, \.menu-title, \.btn\)\)\s*\{\s*align-content:\s*center;/)
  })

  it('las casillas tienen el aspecto de la tarjeta de Peticiones por defecto (primary y relleno base-100 sin marcar)', () => {
    const css = readFileSync(join(ROOT, 'app/assets/css/globals.css'), 'utf8')
    expect(css).toMatch(/@layer utilities\s*\{\s*\.checkbox:not\([^)]*\.checkbox-error\s*\)\s*\{\s*--input-color:\s*var\(--color-primary\);/)
    expect(css).toMatch(/\.checkbox:not\(:checked, :indeterminate[^)]*\)\s*\{\s*background-color:\s*var\(--color-base-100\);/)
  })

  it('ninguna casilla repite el fondo del tema ni lleva una pastilla translúcida detrás', () => {
    const offenders = files.filter(f => f.path.endsWith('.vue')).flatMap(({ path, code }) =>
      [...code.matchAll(/<label[^>]*>\s*<input[^>]*class="[^"]*\bcheckbox\b[^"]*"/g)]
        .filter(m => /\bbg-base-100\/|not-checked:bg-|\sbg-base-100\b/.test(m[0]))
        .map(() => path))
    expect(offenders).toEqual([])
  })
})
