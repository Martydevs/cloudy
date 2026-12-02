// Puerto fijo para que el origen esté en la política CORS del bucket (scripts/storage-setup.ts).
export const E2E_PORT = 3100
export const E2E_URL = `http://localhost:${E2E_PORT}`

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
