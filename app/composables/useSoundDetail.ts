// Un sonido con los datos de su archivo, para su página (`/soundboard/<id>`). Llega con el SSR. Un id que no es UUID no
// se pide: la página muestra «ya no está» sin llamar a la API.
import type { SoundDetail } from '#shared/types/api'
import { isUuid } from '#shared/validation/core'

export function useSoundDetail(id: MaybeRefOrGetter<string>) {
  const valid = computed(() => isUuid(toValue(id)))
  const request = useApiFetch<SoundDetail>(() => `/api/soundboard/sonidos/${toValue(id)}`, {
    key: () => `soundboard-sound-${toValue(id)}`,
    immediate: valid.value,
  })
  /** El sonido no existe, se borró, su audio está en la papelera o el id no es válido. */
  const notFound = computed(() => !valid.value || request.error.value?.statusCode === 404)
  return { ...request, notFound }
}
