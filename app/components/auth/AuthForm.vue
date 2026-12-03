<script setup lang="ts" generic="T extends Record<string, string>">
import type { ZodMiniType } from 'zod/mini'

export interface FormField {
  name: string
  label: string
  type?: 'text' | 'email' | 'password'
  autocomplete?: string
  hint?: string
  /** Ícono decorativo de lucide al inicio del campo (`lucide:mail`); no cambia el nombre accesible. */
  icon?: string
}

// Por dentro el estado es un registro de textos: Regle no puede inferir sobre el genérico `T`, que solo se usa
// en la prop `schema` y en el evento `submit`.
type FormState = Record<string, string>

const props = withDefaults(defineProps<{
  legend: string
  fields: FormField[]
  /** Esquema zod de los campos (texto); puede comparar campos, p. ej. confirmar la contraseña. */
  schema: ZodMiniType<T, T>
  submitLabel: string
  loading?: boolean
  serverError?: string
  initial?: Record<string, string>
  /** Nivel del título dentro de la leyenda: 1 en las páginas de acceso; 2 cuando la página ya tiene su h1 (Mi perfil). */
  headingLevel?: 1 | 2
}>(), { loading: false, serverError: '', initial: () => ({}), headingLevel: 1 })

const emit = defineEmits<{ submit: [data: T] }>()

const formId = useId()
const values = reactive<FormState>(
  Object.fromEntries(props.fields.map(f => [f.name, props.initial[f.name] ?? ''])),
)
const { r$ } = useFormSchema(values, props.schema as unknown as ZodMiniType<FormState, FormState>)
// Antes de hidratar, un envío nativo recargaría la página; el botón espera a que Vue tome el control.
const hydrated = ref(false)
onMounted(() => {
  hydrated.value = true
})

// Al enviar con Enter el foco queda en el último campo: la página navega, el formulario se desmonta y el navegador dispara
// `blur` sobre ese input cuando Regle ya liberó su estado (`r$.$fields` es `undefined`). Antes de desmontar ya no se toca.
let leaving = false
onBeforeUnmount(() => {
  leaving = true
})
function touch(name: string) {
  if (!leaving) r$.$fields[name]?.$touch()
}

// Contraseñas visibles (por campo). Estado local: se pierde al desmontar y nunca se guarda.
const shown = reactive(new Set<string>())
function toggleShown(name: string) {
  if (shown.has(name)) shown.delete(name)
  else shown.add(name)
}
const inputType = (field: FormField) => field.type === 'password' && shown.has(field.name) ? 'text' : (field.type ?? 'text')
/** «Mostrar contraseña», «Ocultar confirmar contraseña»…: un nombre distinto por campo. */
const toggleLabel = (field: FormField) =>
  `${shown.has(field.name) ? 'Ocultar' : 'Mostrar'} ${field.label.charAt(0).toLocaleLowerCase('es')}${field.label.slice(1)}`

const inputId = (name: string) => `${formId}-${name}`
const errorId = (name: string) => `${formId}-${name}-error`
/** Primer error visible del campo (tras salir de él o enviar). */
const errorOf = (name: string): string | undefined => r$.$errors[name]?.[0]

/** Como el servidor: recorta todo salvo las contraseñas y pasa los correos a minúsculas. */
function normalize(data: FormState): T {
  return Object.fromEntries(props.fields.map((field) => {
    const raw = data[field.name] ?? ''
    if (field.type === 'password') return [field.name, raw]
    return [field.name, field.type === 'email' ? raw.trim().toLowerCase() : raw.trim()]
  })) as T
}

async function onSubmit() {
  const { valid, data } = await r$.$validate()
  if (!valid) {
    const first = props.fields.find(f => r$.$fields[f.name]?.$invalid)
    if (first) document.getElementById(inputId(first.name))?.focus()
    return
  }
  emit('submit', normalize(data))
}
</script>

<template>
  <form method="post" novalidate class="flex flex-col gap-4" @submit.prevent="onSubmit">
    <fieldset class="fieldset gap-3">
      <!-- La leyenda nombra el grupo y el encabezado dentro de ella da el título de la página (HTML admite encabezados en `legend`). -->
      <legend class="fieldset-legend" :class="headingLevel === 1 ? 'text-2xl font-bold' : 'text-xl'">
        <component :is="`h${headingLevel}`">{{ legend }}</component>
      </legend>
      <slot name="intro" />

      <div v-if="serverError" role="alert" class="alert alert-error alert-soft">
        <Icon name="lucide:circle-alert" class="size-5 shrink-0" aria-hidden="true" />
        <span>{{ serverError }}</span>
      </div>

      <div v-for="field in fields" :key="field.name" class="flex flex-col gap-1">
        <label :for="inputId(field.name)" class="label text-sm font-medium text-base-content">{{ field.label }}</label>
        <!--
          El input conserva su id, clase y `aria-*`: el ícono y el botón van encima, posicionados, no envuelven al campo.
          `size-5!`: la regla de cada ícono de @nuxt/icon no tiene capa y gana a las utilidades (en el fieldset, 1em = 12 px).
        -->
        <div class="relative">
          <input
            :id="inputId(field.name)"
            v-model="r$.$value[field.name]"
            :name="field.name"
            :type="inputType(field)"
            :autocomplete="field.autocomplete"
            class="input w-full"
            :class="{ 'input-error': errorOf(field.name), 'ps-11': field.icon, 'pe-12': field.type === 'password' }"
            :aria-invalid="errorOf(field.name) ? 'true' : undefined"
            :aria-describedby="errorOf(field.name) ? errorId(field.name) : undefined"
            @blur="touch(field.name)"
          >
          <Icon
            v-if="field.icon"
            :name="field.icon"
            class="pointer-events-none absolute start-3.5 top-1/2 z-10 size-5! -translate-y-1/2 text-base-content/60"
            aria-hidden="true"
            data-field-icon
          />
          <!--
            Mostrar/ocultar: 45 px como el campo. `mousedown.prevent` deja el foco (y el cursor) en el input, así que
            pulsarlo no dispara la validación por `blur`. Sin fondo ni borde al pasar el puntero para no tapar el borde del campo.
          -->
          <button
            v-if="field.type === 'password'"
            type="button"
            class="btn btn-ghost btn-square absolute inset-y-0 end-0 z-10 text-base-content/70 hover:border-transparent hover:bg-transparent hover:text-base-content"
            :aria-label="toggleLabel(field)"
            :aria-pressed="shown.has(field.name)"
            :aria-controls="inputId(field.name)"
            @mousedown.prevent
            @click="toggleShown(field.name)"
          >
            <Icon :name="shown.has(field.name) ? 'lucide:eye-off' : 'lucide:eye'" class="size-5!" aria-hidden="true" />
          </button>
        </div>
        <p v-if="errorOf(field.name)" :id="errorId(field.name)" class="text-sm text-error">
          {{ errorOf(field.name) }}
        </p>
        <p v-else-if="field.hint" class="label text-sm">{{ field.hint }}</p>
        <slot :name="`after-${field.name}`" />
      </div>
    </fieldset>

    <button type="submit" class="btn btn-primary w-full" :disabled="!hydrated || loading || r$.$error">
      <span v-if="loading" class="loading loading-spinner" aria-hidden="true" />
      {{ submitLabel }}
    </button>

    <slot name="footer" />
  </form>
</template>
