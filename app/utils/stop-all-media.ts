// Detiene todo lo que suena en la app y quita sus bandejas: el video de YouTube, la pista larga (sonido largo, audio o
// video del drive) y los efectos cortos. Lo llaman el cierre de sesión (`useAuthClient().signOut`) y la sesión perdida
// (`plugins/api-errors.ts`), sin un contexto de Nuxt: login y /pendiente no tienen la bandeja y lo que siguiera sonando
// quedaría sin controles. Cada reproductor ignora después los eventos tardíos de lo que se cerró aquí.
import { closeLongPlayer } from '~/composables/useLongPlayer'
import { stopSoundEffects } from '~/composables/useSoundPlayer'
import { closeYoutubePlayback } from '~/composables/useYoutubePlayback'

export function stopAllMedia() {
  closeYoutubePlayback()
  closeLongPlayer()
  stopSoundEffects()
}
