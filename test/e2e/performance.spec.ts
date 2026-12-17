// Constitución I / R18 — Presupuestos de rendimiento en móvil 4G: LCP ≤ 2,5 s y CLS ≤ 0,1 en el
// Inicio (50 archivos sembrados), una carpeta con 200 elementos y /upload. Chromium a 360×740 con
// red 4G y CPU ×4 vía CDP; mediana de 3 cargas en frío (caché del navegador desactivada).
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { createPage, setup } from '@nuxt/test-utils/e2e'
import type { BrowserContext, Page } from 'playwright-core'
import { afterAll, describe, expect, it } from 'vitest'
import type { TestContext } from 'vitest'
import { E2E_URL, email, profileUserId, routeYoutubeThumbnails, runId, seedFiles, seedFolder, seedPrayerRequest, seedYoutubeHistory, signedInAs, testSql, viewports, waitForHydration } from './setup/fixtures'

await setup({ host: E2E_URL, browser: true })

const LCP_BUDGET_MS = 2500
const CLS_BUDGET = 0.1
/** JS inicial por ruta (Constitución I). */
const JS_BUDGET_KB = 250
const LOADS = 3
/** Tras el estado con contenido se deja un respiro para que lleguen los últimos candidatos de LCP y desplazamientos. */
const SETTLE_MS = 1000

// Móvil 4G lento (perfil de Lighthouse): 9 Mbps de bajada, 1,5 Mbps de subida, 170 ms de RTT, CPU ×4.
const NETWORK = { offline: false, downloadThroughput: 9e6 / 8, uploadThroughput: 1.5e6 / 8, latency: 170 }
const CPU_RATE = 4

const ADMIN = 'perf-admin'

interface Vitals {
  lcp: number
  cls: number
  /** Diagnóstico de dónde se va el tiempo: TTFB del HTML, DOMContentLoaded, elemento LCP y peticiones /api. */
  ttfb: number
  /** Fin de la respuesta del HTML, primer pintado con contenido y peso del HTML transferido (KB). */
  resp: number
  fcp: number
  html: number
  dcl: number
  lcpElement: string
  api: string[]
  /** Desplazamientos con su valor y los nodos que se movieron (para saber qué arreglar si el CLS se pasa). */
  shifts: string[]
}

type CookieInit = Parameters<BrowserContext['addCookies']>[0][number]
let session: readonly CookieInit[] | null = null
let seed: { folderId: string } | null = null
let page: Page | null = null

/**
 * Una sola sesión en todo el archivo (Neon Auth limita los inicios de sesión) y una sola página
 * acelerada: `createPage` necesita el contexto de @nuxt/test-utils, que solo existe dentro de cada
 * prueba, así que se abre la primera vez que una prueba la pide.
 */
async function throttledPage(): Promise<Page> {
  if (page) return page
  page = await createPage(undefined, { viewport: viewports.phone })
  if (session) await page.context().addCookies(session)
  else {
    await signedInAs(page, 'admin', ADMIN)
    session = await page.context().cookies()
  }
  // Miniaturas de YouTube desde un fixture local (feature 005): los e2e nunca contactan a YouTube.
  await routeYoutubeThumbnails(page)
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Network.enable')
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
  await cdp.send('Network.emulateNetworkConditions', NETWORK)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU_RATE })
  return page
}

/** Inicio con 50 archivos y una carpeta con 200; se siembran cuando ya existe el perfil (tras iniciar sesión). */
async function seeded(): Promise<{ folderId: string }> {
  if (seed) return seed
  await throttledPage()
  const owner = await profileUserId(email(ADMIN))
  const homeFolder = await seedFolder(`Inicio ${runId()}`, owner)
  await seedFiles(owner, homeFolder, 50, `Reciente ${runId()}`)
  const folderId = await seedFolder(`Rendimiento ${runId()}`, owner)
  await seedFiles(owner, folderId, 200, `Elemento ${runId()}`)
  seed = { folderId }
  return seed
}

/**
 * LCP: último candidato reportado (en ms desde la navegación). CLS: ventanas de sesión de 1 s con
 * tope de 5 s (la definición de Web Vitals) ignorando los desplazamientos tras una interacción.
 */
function measure(p: Page): Promise<Vitals> {
  return p.evaluate((settle) => new Promise<Vitals>((resolve) => {
    let lcp = 0
    let lcpElement = ''
    const describe = (el: Element | null | undefined) => {
      if (!el) return '?'
      const cls = (el.getAttribute('class') ?? '').split(' ').slice(0, 3).join('.')
      return `<${el.tagName.toLowerCase()}${cls ? `.${cls}` : ''}> "${(el.textContent ?? '').trim().slice(0, 30)}"`
    }
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & { element?: Element | null })[]) {
        lcp = entry.startTime
        lcpElement = describe(entry.element)
      }
    }).observe({ type: 'largest-contentful-paint', buffered: true })

    let cls = 0
    let windowValue = 0
    let windowStart = 0
    let previous = 0
    const shifts: string[] = []
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & { value: number, hadRecentInput: boolean, sources?: { node?: Node | null }[] })[]) {
        if (entry.hadRecentInput) continue
        shifts.push(`${entry.value.toFixed(3)}@${Math.round(entry.startTime)} ${(entry.sources ?? []).map(s => describe(s.node instanceof Element ? s.node : s.node?.parentElement)).join(' | ')}`)
        if (windowValue > 0 && entry.startTime - previous < 1000 && entry.startTime - windowStart < 5000) {
          windowValue += entry.value
        }
        else {
          windowValue = entry.value
          windowStart = entry.startTime
        }
        previous = entry.startTime
        cls = Math.max(cls, windowValue)
      }
    }).observe({ type: 'layout-shift', buffered: true })

    setTimeout(() => {
      const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
      const api = (performance.getEntriesByType('resource') as PerformanceResourceTiming[])
        .filter(r => new URL(r.name).pathname.startsWith('/api/'))
        .map(r => `${new URL(r.name).pathname.replace(/[0-9a-f-]{36}/g, ':id')} ${Math.round(r.startTime)}→${Math.round(r.responseEnd)}`)
      resolve({
        lcp: Math.round(lcp),
        cls: Number(cls.toFixed(4)),
        ttfb: Math.round(nav?.responseStart ?? 0),
        resp: Math.round(nav?.responseEnd ?? 0),
        fcp: Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0),
        html: Math.round((nav?.transferSize ?? 0) / 1024),
        dcl: Math.round(nav?.domContentLoadedEventEnd ?? 0),
        lcpElement,
        api,
        shifts,
      })
    }, settle)
  }), SETTLE_MS)
}

/**
 * Calienta servidor y BD justo antes de cada carga medida: la misma ruta, pedida desde Node con la sesión. El servidor de
 * los e2e cierra sus conexiones salientes (Neon) tras ~4 s sin usarlas, y volver a abrirlas desde esta máquina cuesta
 * 1–1,5 s de TTFB (medido: /soundboard responde en ~370 ms con la conexión viva y en ~1 900 ms tras 4,5 s de pausa). Una
 * carga con red y CPU simuladas dura más de 4 s, así que cada carga le dejaba la conexión fría a la siguiente en las páginas
 * que no vuelven a pedir datos enseguida. Es el mismo artefacto del laboratorio que la carga de calentamiento de `audit`;
 * la caché del navegador sigue apagada y la red y la CPU simuladas no cambian.
 */
async function warm(p: Page, path: string): Promise<void> {
  const cookie = (await p.context().cookies()).map(c => `${c.name}=${c.value}`).join('; ')
  await (await fetch(`${E2E_URL}${path}`, { headers: { cookie } })).arrayBuffer()
}

async function load(p: Page, path: string, ready?: (page: Page) => Promise<void>): Promise<Vitals> {
  await warm(p, path)
  await p.goto(`${E2E_URL}${path}`, { waitUntil: 'load' })
  await waitForHydration(p)
  // Se mide el estado con contenido, no el skeleton: el LCP real llega con los datos.
  await expect.poll(() => p.locator('[aria-busy="true"]').count(), { message: `${path}: sigue cargando` }).toBe(0)
  await ready?.(p)
  return measure(p)
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2
}

type Annotate = TestContext['annotate']

/**
 * JS inicial de una ruta en KB gzip: los módulos que la página ejecuta al abrir (script de entrada + `modulepreload`), no los
 * `prefetch` de los `Lazy*` ni los `import()` posteriores. No depende de la red simulada: se reporta aunque luego falle el LCP.
 */
async function initialJs(p: Page, path: string, annotate: Annotate): Promise<{ kb: number, urls: string[], html: string }> {
  const response = await p.goto(`${E2E_URL}${path}`)
  expect(response?.ok(), `${path}: respuesta SSR`).toBe(true)
  const html = await response!.text()
  const urls = await p.evaluate((html) => {
    const ssr = new DOMParser().parseFromString(html, 'text/html')
    const scripts = ssr.querySelectorAll('script[type="module"][src], link[rel="modulepreload"][href]')
    return [...new Set([...scripts].map(script => new URL((script.getAttribute('src') ?? script.getAttribute('href'))!, location.href).href))]
  }, html)
  let gzip = 0
  for (const url of urls) {
    const module = await fetch(url)
    expect(module.ok, `${path}: no se pudo medir ${url}`).toBe(true)
    gzip += gzipSync(Buffer.from(await module.arrayBuffer())).byteLength
  }
  const kb = gzip / 1024
  await annotate(`${path}: JS inicial ${kb.toFixed(1)} KB gzip en ${urls.length} módulos`, 'perf')
  process.stdout.write(`[perf] ${path} · JS inicial ${kb.toFixed(1)} KB gzip en ${urls.length} módulos\n`)
  expect(urls.length).toBeGreaterThan(0)
  return { kb, urls, html }
}

/**
 * Los números se anotan en la prueba (el reporter los muestra también cuando pasa) y se escriben
 * directo a stdout: `console.*` dentro del worker puede quedar oculto para las pruebas que pasan.
 */
async function audit(path: string, annotate: Annotate, { assertLcp = true, lcpElement, ready }: {
  assertLcp?: boolean
  lcpElement?: RegExp
  ready?: (page: Page) => Promise<void>
} = {}): Promise<{ lcp: number, cls: number }> {
  const p = await throttledPage()
  // Una carga de calentamiento que no cuenta: la primera SSR de cada ruta tras arrancar el servidor
  // paga el código de la ruta y la conexión TLS a Neon (+200–500 ms de TTFB), un artefacto del
  // laboratorio y no del producto. Solo calienta servidor y BD: la caché del navegador sigue apagada.
  await load(p, path, ready)
  const runs: Vitals[] = []
  for (let i = 0; i < LOADS; i++) runs.push(await load(p, path, ready))
  const lcp = median(runs.map(r => r.lcp))
  const cls = median(runs.map(r => r.cls))
  const summary = `LCP ${lcp} ms · CLS ${cls} · cargas: ${runs.map(r => `${r.lcp} ms / ${r.cls}`).join(', ')}`
  const detail = runs.map((r, i) => `carga ${i + 1}: TTFB ${r.ttfb} · resp ${r.resp} · FCP ${r.fcp} · DCL ${r.dcl} · LCP ${r.lcp} en ${r.lcpElement} · html ${r.html} KB · api: ${r.api.join(', ') || '—'}${r.shifts.length ? ` · desplazamientos: ${r.shifts.join(' ; ')}` : ''}`)
  process.stdout.write(`[perf] ${path} · ${summary}\n${detail.map(d => `[perf]   ${d}\n`).join('')}`)
  await annotate(summary, 'perf')
  for (const d of detail) await annotate(d, 'perf')
  if (assertLcp) expect(lcp, `${path}: LCP ${lcp} ms supera ${LCP_BUDGET_MS} ms`).toBeLessThanOrEqual(LCP_BUDGET_MS)
  if (lcpElement) for (const run of runs) expect(run.lcpElement).toMatch(lcpElement)
  expect(cls, `${path}: CLS ${cls} supera ${CLS_BUDGET}`).toBeLessThanOrEqual(CLS_BUDGET)
  return { lcp, cls }
}

const ASSISTANT_PACKAGES = ['@ai-sdk/vue', 'ai', 'marked', 'dompurify', 'shiki'] as const
const ASSISTANT_PERF_TITLE = 'Chat de rendimiento'
const ASSISTANT_PERF_ANSWER = 'El equipo llega temprano.'
let assistantThreadId: string | undefined

async function seedAssistantThread() {
  if (assistantThreadId) return assistantThreadId
  const id = randomUUID()
  const owner = await profileUserId(email(ADMIN))
  const sql = testSql()
  await sql`INSERT INTO assistant_threads (id, user_id, title) VALUES (${id}, ${owner}, ${ASSISTANT_PERF_TITLE})`
  await sql`INSERT INTO assistant_messages (id, thread_id, role, parts, seq) VALUES
    (${randomUUID()}, ${id}, 'user', ${JSON.stringify([{ type: 'text', text: '¿A qué hora llega el equipo?' }])}::jsonb, 1),
    (${randomUUID()}, ${id}, 'assistant', ${JSON.stringify([{ type: 'text', text: `**${ASSISTANT_PERF_ANSWER}**` }])}::jsonb, 2)`
  assistantThreadId = id
  return id
}

/** Los mapas del build de e2e identifican los módulos aunque cambien sus nombres o el minificador. */
async function assistantPackagesIn(urls: string[], { requireSources = true }: { requireSources?: boolean } = {}) {
  const sources = await Promise.all(urls.map(async (url) => {
    const path = new URL(url).pathname.slice(1)
    try {
      const map: { sources: string[] } = JSON.parse(await readFile(join('.output/public', `${path}.map`), 'utf8'))
      return map.sources.map(source => source.replaceAll('\\', '/'))
    }
    catch (error) {
      // Rolldown también emite módulos de runtime sin fuentes ni mapa.
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw error
    }
  }))
  const modules = sources.flat()
  if (requireSources) expect(modules.length, 'Usa un build con mapas (e2e, o bun run analyze con E2E_SKIP_BUILD=1)').toBeGreaterThan(0)
  return ASSISTANT_PACKAGES.filter(pkg => modules.some(source =>
    source.includes(`/node_modules/${pkg}/`) || (pkg === 'shiki' && source.includes('/node_modules/@shikijs/'))))
}

function waitForAssistantRecents(p: Page) {
  // En móvil la barra lateral está oculta, pero su lista se monta y carga igual.
  return p.locator('a').getByText(ASSISTANT_PERF_TITLE, { exact: true }).waitFor({ state: 'attached' })
}

async function auditVisibleRecents(p: Page, path: string, annotate: Annotate) {
  await p.setViewportSize(viewports.desktop)
  try {
    const { cls } = await load(p, path, p => p.getByRole('link', { name: ASSISTANT_PERF_TITLE, exact: true }).waitFor())
    await annotate(`${path}: CLS con Recientes visible ${cls}`, 'perf')
    expect(cls, `${path}: CLS con Recientes visible`).toBeLessThanOrEqual(CLS_BUDGET)
  }
  finally {
    await p.setViewportSize(viewports.phone)
  }
}

describe('Constitución I · Web Vitals en móvil 4G (T155)', () => {
  afterAll(async () => {
    await page?.close()
    page = null
  })

  it('/ con 50 archivos recientes', async ({ annotate }) => {
    await seeded()
    await audit('/', annotate)
  })

  it('/archivos/<carpeta> con 200 elementos', async ({ annotate }) => {
    const { folderId } = await seeded()
    await audit(`/archivos/${folderId}`, annotate)
  })

  it('/upload (pública, envío de un solo paso)', async ({ annotate }) => {
    await audit('/upload', annotate)
  })

  it('/solicitudes (feature 003)', async ({ annotate }) => {
    await seeded()
    await audit('/solicitudes', annotate)
  })

  it('/asistente pinta el saludo y difiere las dependencias del chat', async ({ annotate }) => {
    const p = await throttledPage()
    await seedAssistantThread()
    const path = '/asistente'
    const { kb, urls } = await initialJs(p, path, annotate)
    expect(await assistantPackagesIn(urls)).toEqual([])
    expect(kb, `${path}: ${kb} KB de JS inicial`).toBeLessThanOrEqual(JS_BUDGET_KB)
    await audit(path, annotate, { lcpElement: /^<h1[.>].*"Hola, /, ready: waitForAssistantRecents })
    await auditVisibleRecents(p, path, annotate)
  })

  it('/asistente/<id> pinta el hilo guardado en SSR y carga Markdown aparte', async ({ annotate }) => {
    const p = await throttledPage()
    const id = await seedAssistantThread()
    const path = `/asistente/${id}`
    const { kb, urls: initialUrls, html } = await initialJs(p, path, annotate)
    expect(html).toContain('**El equipo llega temprano.**')
    expect(html).toContain('data-role="assistant"')
    expect(await assistantPackagesIn(initialUrls)).toEqual([])
    expect(kb, `/asistente/<id>: ${kb} KB de JS inicial`).toBeLessThanOrEqual(JS_BUDGET_KB)
    await audit(path, annotate, { ready: async p => {
      await waitForAssistantRecents(p)
      await p.getByRole('log', { name: 'Conversación' }).locator('strong').getByText(ASSISTANT_PERF_ANSWER).waitFor()
    } })

    const laterUrls = await p.evaluate((initialUrls) => {
      const entries = performance.getEntriesByType('resource') as PerformanceResourceTiming[]
      const lastInitialResponse = Math.max(...entries.filter(entry => initialUrls.includes(entry.name)).map(entry => entry.responseEnd))
      if (!Number.isFinite(lastInitialResponse)) throw new Error('No se registraron los módulos iniciales')
      return entries.filter(entry => entry.startTime >= lastInitialResponse && /^\/_nuxt\/.*\.js$/.test(new URL(entry.name).pathname))
        .map(entry => entry.name)
    }, initialUrls)
    const later = laterUrls.filter(url => !initialUrls.includes(url))
    expect(await assistantPackagesIn(later)).toEqual(['marked', 'dompurify'])
    // `initialJs` mide lo que declara el SSR. Un chat guardado carga además Markdown en cuanto se monta, siempre: el
    // presupuesto de esta ruta cuenta también esos trozos (los que traen `marked` o `dompurify`).
    let markdownBytes = 0
    for (const url of later) {
      if ((await assistantPackagesIn([url], { requireSources: false })).length === 0) continue
      markdownBytes += gzipSync(Buffer.from(await (await fetch(url)).arrayBuffer())).byteLength
    }
    const withMarkdown = kb + markdownBytes / 1024
    await annotate(`${path}: JS inicial + Markdown ${withMarkdown.toFixed(1)} KB gzip`, 'perf')
    process.stdout.write(`[perf] ${path} · JS inicial + Markdown ${withMarkdown.toFixed(1)} KB gzip\n`)
    expect(withMarkdown, `/asistente/<id>: ${withMarkdown.toFixed(1)} KB de JS inicial con Markdown`).toBeLessThanOrEqual(JS_BUDGET_KB)
    await auditVisibleRecents(p, path, annotate)
  })

  // Calendario: el LCP es texto de la franja superior (SSR); SVAR llega después de hidratar, en su propio trozo, y su
  // esqueleto llena la misma caja que el calendario (`--calendar-h`, sin CLS). `audit` también comprueba el JS inicial de
  // la ruta, que ya no incluye el formulario (vive en sus propias páginas).
  it('/calendario con 20 días agendados en los próximos 30', async ({ annotate }) => {
    await seeded()
    const owner = await profileUserId(email(ADMIN))
    const sql = testSql()
    await sql`
      WITH days AS (
        INSERT INTO work_days (title, work_date, kind, created_by)
        SELECT 'Rendimiento ' || ${runId()} || ' ' || n, (now() AT TIME ZONE 'America/Monterrey')::date + n, CASE WHEN n % 3 = 0 THEN 'special' ELSE 'normal' END::work_day_kind, ${owner}
        FROM generate_series(0, 19) AS n
        RETURNING id
      )
      INSERT INTO work_day_slots (work_day_id, start_time, end_time)
      SELECT id, '09:00', '11:00' FROM days
    `
    await audit('/calendario', annotate)
  })

  // El formulario de un día como página: su JS viaja solo en esta ruta (y en la de editar) y debe caber en el presupuesto.
  it('/calendario/nuevo (formulario de agendar)', async ({ annotate }) => {
    await seeded()
    await audit('/calendario/nuevo', annotate)
  })

  // Feature 005 · SC-007: el historial compartido con 5 000 videos; la primera página responde en < 2 s.
  it('/youtube con 5 000 videos en el historial (feature 005)', async ({ annotate }) => {
    const p = await throttledPage()
    const owner = await profileUserId(email(ADMIN))
    await seedYoutubeHistory(owner, 5000, 'perf')
    const cookie = (await p.context().cookies()).map(c => `${c.name}=${c.value}`).join('; ')
    const timings: number[] = []
    for (let i = 0; i < 3; i++) {
      const start = performance.now()
      const res = await fetch(`${E2E_URL}/api/youtube/history`, { headers: { cookie } })
      timings.push(Math.round(performance.now() - start))
      expect(res.status).toBe(200)
      expect((await res.json() as { items: unknown[] }).items).toHaveLength(24)
    }
    const ms = median(timings)
    await annotate(`historial de YouTube, primera página: ${ms} ms (${timings.join(', ')})`, 'perf')
    expect(ms, `historial: ${ms} ms`).toBeLessThan(2000)
    await audit('/youtube', annotate)
  })

  it('/youtube/<id> (feature 005)', async ({ annotate }) => {
    await throttledPage()
    await audit('/youtube/okShortVid1', annotate)
  })

  // Feature 007 · SC-005 y T082: 12 tarjetas con foto (sin miniatura) y el JS inicial de la ruta ≤ 250 KB gzip. Excepción aceptada
  // (plan.md, Complexity Tracking): la foto de la primera tarjeta es el LCP y no tiene miniatura, así que el presupuesto de LCP se
  // afirma para el **texto** de las tarjetas (fotos bloqueadas) y el LCP con fotos solo se reporta.
  it('/peticiones con 12 peticiones aprobadas (feature 007)', async ({ annotate }) => {
    const p = await throttledPage()
    const owner = await profileUserId(email(ADMIN))
    for (let i = 0; i < 12; i++) {
      await seedPrayerRequest(owner, { senderName: `Perf ${i + 1} ${runId()}`, reviewedAt: new Date(Date.now() - i * 1000) })
    }
    // JS inicial primero (no depende de la red simulada).
    const { kb } = await initialJs(p, '/peticiones', annotate)
    expect(kb, `/peticiones: ${kb} KB de JS inicial`).toBeLessThanOrEqual(JS_BUDGET_KB)

    // Con fotos: solo se reporta (excepción aceptada). CLS sí se afirma: las cajas de las fotos tienen proporción fija.
    const withPhotos = await audit('/peticiones', annotate, { assertLcp: false })
    await annotate(`/peticiones con fotos (informativo): LCP ${withPhotos.lcp} ms`, 'perf')

    // Sin fotos: el texto y las cajas de las tarjetas deben estar utilizables dentro del presupuesto (SC-005).
    await p.route('**/api/files/*/content', route => route.abort())
    try {
      await audit('/peticiones', annotate)
    }
    finally {
      await p.unroute('**/api/files/*/content')
    }
  })

  // Panel de sonidos: tarjetas de solo texto (sin imágenes) que llegan con el SSR; howler y los diálogos son trozos aparte, así
  // que el JS inicial no los incluye. La precarga del audio empieza después de hidratar: aquí se corta (los sonidos sembrados
  // no tienen bytes) para medir solo la página.
  it('/soundboard con 40 sonidos en 5 categorías', async ({ annotate }) => {
    const p = await throttledPage()
    const owner = await profileUserId(email(ADMIN))
    const folderId = await seedFolder(`Soundboard perf ${runId()}`, owner)
    const fileIds = await seedFiles(owner, folderId, 40, `Sonido ${runId()}`)
    await testSql()`
      INSERT INTO sounds (name, category, file_id, duration_ms, created_by)
      SELECT 'Efecto ' || n, 'Categoría ' || (n % 5), id, 1000 + n * 100, ${owner}
      FROM unnest(${fileIds}::uuid[]) WITH ORDINALITY AS t(id, n)
    `
    const { kb } = await initialJs(p, '/soundboard', annotate)
    expect(kb, `/soundboard: ${kb} KB de JS inicial`).toBeLessThanOrEqual(JS_BUDGET_KB)
    // La página de un sonido: el reproductor y sus acciones también caben en el presupuesto (no pide audio hasta reproducir).
    const [sound] = await testSql()`SELECT s.id FROM sounds s WHERE s.file_id = ${fileIds[0]!}`
    const { kb: soundKb } = await initialJs(p, `/soundboard/${sound!.id}`, annotate)
    expect(soundKb, `/soundboard/<id>: ${soundKb} KB de JS inicial`).toBeLessThanOrEqual(JS_BUDGET_KB)
    await p.route('**/api/files/*/content', route => route.abort())
    try {
      await audit('/soundboard', annotate)
    }
    finally {
      await p.unroute('**/api/files/*/content')
      // Los 40 sonidos sembrados no tienen audio: se mandan a la papelera (las lecturas del panel solo ven archivos
      // visibles) para que las pruebas que corren después no reciban sus filas de error al precargar.
      await testSql()`UPDATE files SET deleted_at = now() WHERE id = ANY(${fileIds}::uuid[])`
    }
  })
})

// La búsqueda por nombre responde en < 2 s con 5 000 archivos (la búsqueda por el texto leído se retiró con la feature 002).
describe('búsqueda por nombre con 5 000 archivos', () => {
  it('GET /api/files/search?q=<palabra del nombre> responde en menos de 2 s', async ({ annotate }) => {
    const p = await throttledPage()
    const owner = await profileUserId(email(ADMIN))
    const folderId = await seedFolder(`Texto ${runId()}`, owner)
    const word = `girasol${runId()}`
    await seedFiles(owner, folderId, 5000, `Nota ${runId()}`)
    // Un puñado con la palabra buscada en el nombre, entre las 5 000.
    await seedFiles(owner, folderId, 50, word)
    const cookie = (await p.context().cookies()).map(c => `${c.name}=${c.value}`).join('; ')
    const timings: number[] = []
    let found = 0
    for (let i = 0; i < 3; i++) {
      const start = performance.now()
      const res = await fetch(`${E2E_URL}/api/files/search?q=${word}`, { headers: { cookie } })
      timings.push(Math.round(performance.now() - start))
      expect(res.status).toBe(200)
      const body = await res.json() as { files: { name: string }[] }
      found = body.files.length
      expect(body.files.every(f => f.name.includes(word))).toBe(true)
    }
    const ms = median(timings)
    await annotate(`búsqueda por nombre: ${ms} ms (${timings.join(', ')}) · ${found} resultados en la primera página`, 'perf')
    expect(found).toBeGreaterThan(0)
    expect(ms, `búsqueda por nombre: ${ms} ms`).toBeLessThan(2000)
  })
})
