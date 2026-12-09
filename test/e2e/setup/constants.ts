// Puerto fijo para que el origen esté en la política CORS del bucket (scripts/storage-setup.ts).
export const E2E_PORT = 3100
export const E2E_URL = `http://localhost:${E2E_PORT}`

/**
 * Videos de escenario del stub de `cloudy-api` para «Mover a soundboard» (`SCENARIOS` en `cloudy-api-stub.ts`; cualquier
 * otro ID válido, como `okShortVid1`, entrega un MP3 de 3 s). Los demás escenarios de YouTube están junto al stub.
 */
export const SOUNDBOARD_IMPORT_VIDEOS = {
  /** MP3 de 3 s: un efecto que suena desde su tarjeta. */
  short: 'okShortVid1',
  /** MP3 de 40 s: un sonido «Largo», que se escucha en su página. */
  long: 'longAudVid1',
  /** Llega como `audio/mpeg` pero el navegador no puede leer su duración. */
  unreadable: 'badAudVid01',
  /** El trabajo anuncia 150 MB: pasa del tope de 100 MB antes de bajarse. */
  oversize: 'bigAudVid01',
  /** Tarda 6 s en prepararse: da tiempo a cancelar o a navegar. */
  slow: 'slowJobVid1',
  /** En vivo: no se puede descargar. */
  live: 'liveVideo01',
  /** YouTube lo bloquea con su verificación anti-robots dentro del trabajo (la ficha sí carga; `botCheckVd1` falla ya en la sonda). */
  botCheck: 'itemBotChk1',
} as const

/**
 * Enlaces de escenario de `POST /api/lyrics/extract` en el stub de `cloudy-api` (`cloudy-api-stub.ts`): el último segmento
 * elige qué devuelve. Para canciones distintas en una misma corrida, usar `letrasUrl('<slug-único>')`.
 */
export const letrasUrl = (slug: string) => `https://www.letras.com/e2e/${slug}/`
export const LYRICS_SCENARIOS = {
  /** Una canción real (`letras-song.json`, quickstart § 2). */
  real: 'https://www.letras.com/musiko/de-buenas-part-josh-gamez/',
  noLyrics: letrasUrl('sin-letra'),
  tooLong: letrasUrl('muy-larga'),
  /** Letras.com no respondió (502 `upstream_unavailable`). */
  runFailed: letrasUrl('fallo-del-run'),
  /** Letras.com limitó las peticiones (503 `upstream_rate_limited`). */
  busy: letrasUrl('ocupado'),
  redirects: letrasUrl('redirige'),
  withAccents: letrasUrl('con-tildes'),
} as const
