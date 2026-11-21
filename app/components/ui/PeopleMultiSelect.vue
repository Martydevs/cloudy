<script setup lang="ts">
// Selector múltiple de personas: un campo de búsqueda que abre una lista (avatar con la inicial + nombre) y, arriba, las
// personas elegidas como avatares encimados que se quitan al tocarlos. Sigue el patrón «Combobox with listbox popup» de
// WAI-ARIA APG: el foco nunca sale del campo y la fila activa se anuncia con `aria-activedescendant`. La lista sigue
// abierta al elegir (selección múltiple) y los nombres elegidos siempre están en texto bajo el campo, no solo al pasar
// el cursor. Solo se dibuja con datos: cargar y fallar son estados de quien lo usa.
export interface PersonOption { id: string, name: string }
export interface PeopleMultiSelectCopy {
  placeholder: string
  /** Nombre accesible de la fila de avatares elegidos. */
  selected: string
  /** Texto del recuadro de avatares cuando no hay nadie elegido. */
  noneSelected: string
  /** Texto del recuadro de nombres cuando no hay nadie elegido. */
  namesEmpty: string
  /** Nadie coincide con lo escrito. */
  empty: string
  /** Se llegó a `max`. */
  full: string
  remove: (name: string) => string
  /** Avisos para lectores de pantalla; `count` es cuántas personas quedan elegidas. */
  added: (name: string, count: number) => string
  removed: (name: string, count: number) => string
}

const props = defineProps<{
  /** Todas las personas que se pueden elegir; el filtro por nombre se hace aquí. */
  options: PersonOption[]
  /** Nombre accesible del campo y de la lista. */
  label: string
  max?: number
  copy: PeopleMultiSelectCopy
}>()
const selected = defineModel<string[]>({ required: true })

const uid = useId()
const root = useTemplateRef<HTMLElement>('root')
const input = useTemplateRef<HTMLInputElement>('input')
const open = ref(false)
const query = ref('')
/** Índice de la fila activa dentro de `filtered`; -1 = ninguna. */
const active = ref(-1)
const announcement = ref('')

const byId = computed(() => new Map(props.options.map(person => [person.id, person])))
const chosen = computed(() => selected.value.flatMap(id => byId.value.get(id) ?? []))
const filtered = computed(() => {
  const needle = query.value.trim().toLowerCase()
  return needle ? props.options.filter(person => person.name.toLowerCase().includes(needle)) : props.options
})
const full = computed(() => props.max !== undefined && selected.value.length >= props.max)
const isSelected = (id: string) => selected.value.includes(id)
const isDisabled = (id: string) => full.value && !isSelected(id)
const optionId = (index: number) => `${uid}-option-${index}`

onClickOutside(root, () => {
  open.value = false
})

watch(open, (isOpen) => {
  if (!isOpen) active.value = -1
})

// La fila activa siempre a la vista, aunque la lista tenga desplazamiento.
watch(active, async (index) => {
  if (index < 0) return
  await nextTick()
  document.getElementById(optionId(index))?.scrollIntoView({ block: 'nearest' })
})

function onInput() {
  open.value = true
  // Al escribir queda activa la primera coincidencia: Enter la elige sin tener que bajar con la flecha.
  active.value = query.value.trim() && filtered.value.length > 0 ? 0 : -1
  if (filtered.value.length === 0) announcement.value = props.copy.empty
}

// La cuenta sale de la lista nueva: `selected` no cambia hasta que quien usa el componente vuelve a dibujar.
function remove(person: PersonOption) {
  const next = selected.value.filter(id => id !== person.id)
  selected.value = next
  announcement.value = props.copy.removed(person.name, next.length)
}

function toggle(person: PersonOption) {
  if (isSelected(person.id)) return remove(person)
  if (full.value) return
  const count = selected.value.length + 1
  selected.value = [...selected.value, person.id]
  announcement.value = [props.copy.added(person.name, count), count === props.max ? props.copy.full : ''].filter(Boolean).join(' ')
  // Como al agregar destinatarios (APG): el texto se limpia para buscar a la siguiente persona, sin mover la fila activa.
  if (query.value) {
    query.value = ''
    active.value = props.options.findIndex(option => option.id === person.id)
  }
}

/** Mientras vale `true`, enfocar el campo no abre la lista (el foco vuelve a él al quitar el último avatar). */
let quietFocus = false

async function removeFromAvatars(person: PersonOption, index: number) {
  remove(person)
  // El botón pulsado desaparece: el foco pasa al avatar que ocupa su lugar (o al anterior) y, si no queda ninguno, al campo.
  await nextTick()
  const buttons = root.value?.querySelectorAll<HTMLElement>('[data-avatar]') ?? []
  const next = buttons[Math.min(index, buttons.length - 1)]
  if (next) return next.focus()
  quietFocus = true
  input.value?.focus()
  quietFocus = false
}

function onFocus() {
  if (!quietFocus) open.value = true
}

function onKeydown(event: KeyboardEvent) {
  const last = filtered.value.length - 1
  switch (event.key) {
    case 'ArrowDown':
      event.preventDefault()
      active.value = Math.min(active.value + 1, last)
      open.value = true
      break
    case 'ArrowUp':
      event.preventDefault()
      // Sin fila activa (o con la lista cerrada), ↑ va a la última.
      active.value = active.value < 0 ? last : Math.max(active.value - 1, 0)
      open.value = true
      break
    case 'Home':
    case 'End':
      // Sin fila activa, Inicio y Fin mueven el cursor del texto, como en cualquier campo.
      if (!open.value || active.value < 0) return
      event.preventDefault()
      active.value = event.key === 'Home' ? 0 : last
      break
    case 'Enter': {
      // Con la lista abierta, Enter nunca envía el formulario que contenga al campo.
      if (!open.value) return
      event.preventDefault()
      const person = filtered.value[active.value]
      if (person) toggle(person)
      break
    }
    case 'Escape':
      if (open.value) open.value = false
      else if (query.value) query.value = ''
      else return
      event.preventDefault()
      event.stopPropagation()
      break
    case 'Tab':
      open.value = false
      break
  }
}
</script>

<template>
  <div ref="root" class="flex flex-col gap-2">
    <!-- Un solo recuadro para las tres partes: avatares arriba, campo en medio (sus bordes de arriba y abajo hacen de
         divisores) y nombres abajo. Sin `overflow-hidden`: la lista se abre por fuera del recuadro. -->
    <div data-box class="rounded-field border border-base-300">
      <!-- Mide lo mismo vacío que con una fila de avatares (44 px + relleno): elegir a la primera persona no mueve el
           campo. Cada avatar se monta 16 px sobre el anterior; `pl-4` compensa el primero, también en cada fila nueva. -->
      <div data-chosen class="flex min-h-13 items-center p-1">
        <p v-if="chosen.length === 0" class="px-2 text-sm italic text-base-content/70">{{ copy.noneSelected }}</p>
        <ul v-else class="flex flex-wrap pl-4" :aria-label="copy.selected">
          <li v-for="(person, index) in chosen" :key="person.id" class="-ml-4">
            <button
              type="button"
              data-avatar
              class="relative flex size-11 cursor-pointer items-center justify-center rounded-full hover:z-10 focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary"
              :aria-label="copy.remove(person.name)"
              :title="person.name"
              @click="removeFromAvatars(person, index)"
            >
              <UserAvatar :name="person.name" class="ring-2 ring-base-100" />
            </button>
          </li>
        </ul>
      </div>

      <div class="relative">
        <label class="input w-full rounded-none border-x-0 border-y-2 border-primary bg-primary/10 font-medium focus-within:bg-base-100">
          <input
            ref="input"
            v-model="query"
            type="text"
            role="combobox"
            class="grow placeholder:text-base-content"
            autocomplete="off"
            :placeholder="copy.placeholder"
            :aria-label="label"
            aria-autocomplete="list"
            :aria-expanded="open"
            :aria-controls="open && filtered.length > 0 ? `${uid}-list` : undefined"
            :aria-activedescendant="open && active >= 0 ? optionId(active) : undefined"
            :aria-describedby="chosen.length > 0 ? `${uid}-names` : undefined"
            @focus="onFocus"
            @click="open = true"
            @input="onInput"
            @keydown="onKeydown"
          >
          <Icon name="lucide:chevron-down" class="size-5 shrink-0 text-primary" aria-hidden="true" />
        </label>
        <div v-if="open" class="absolute inset-x-0 top-full z-20 mt-1 rounded-box border border-base-300 bg-base-100 p-1 shadow-lg">
          <p v-if="filtered.length === 0" class="px-3 py-2 text-sm text-base-content/70">{{ copy.empty }}</p>
          <ul v-else :id="`${uid}-list`" role="listbox" aria-multiselectable="true" :aria-label="label" class="max-h-60 overflow-y-auto">
            <!-- `mousedown.prevent`: tocar una fila no le quita el foco al campo. -->
            <li
              v-for="(person, index) in filtered"
              :id="optionId(index)"
              :key="person.id"
              role="option"
              class="flex min-h-11 items-center gap-3 rounded-field px-2 py-1"
              :class="[index === active ? 'bg-base-200' : '', isDisabled(person.id) ? 'cursor-not-allowed opacity-60' : 'cursor-pointer']"
              :aria-selected="isSelected(person.id)"
              :aria-disabled="isDisabled(person.id) ? 'true' : undefined"
              @mousedown.prevent
              @click="toggle(person)"
            >
              <UserAvatar :name="person.name" />
              <span class="min-w-0 flex-1 break-words">{{ person.name }}</span>
              <Icon v-if="isSelected(person.id)" name="lucide:check" class="size-5 shrink-0 text-primary" aria-hidden="true" />
            </li>
          </ul>
        </div>
      </div>

      <!-- Siempre presente, con el alto de una línea: los nombres de la primera persona no empujan lo de abajo. El texto
           de «nadie elegido» no describe al campo (`aria-describedby` solo se pone con alguien elegido). -->
      <p :id="`${uid}-names`" data-names class="line-clamp-2 box-content min-h-5 px-3 py-2 text-sm text-base-content/70" :class="{ italic: chosen.length === 0 }">
        {{ chosen.length > 0 ? chosen.map(person => person.name).join(', ') : copy.namesEmpty }}
      </p>
    </div>
    <p v-if="full" class="text-sm text-base-content/70">{{ copy.full }}</p>
    <p class="sr-only" role="status">{{ announcement }}</p>
  </div>
</template>
