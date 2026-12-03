<script setup lang="ts">
// Menú del panel en teléfono y tableta (bajo `lg`), dentro de la hoja inferior (`BottomDrawer`): las mismas secciones,
// contadores y página activa que el menú lateral, pero como cuadrícula de iconos con su nombre, y la cuenta a la vista
// (sin submenú: nada teleportado a `body` se podría pulsar bajo un `<dialog>` modal).
// `badges`: contador por ruta (`item.to`), como en `AppSidebar`.
const props = defineProps<{ badges?: Partial<Record<string, number>> }>()
// `ready`: el menú llega diferido (`LazyAppMobileMenu`); al montarse avisa para que la hoja enfoque su primer enlace.
const emit = defineEmits<{ navigate: [], ready: [] }>()
onMounted(() => emit('ready'))

const route = useRoute()
const { profile } = useMe()
const items = useNavItems()
const { logout } = useAuthClient()

const count = (to: string) => props.badges?.[to] ?? 0

// Fila de cuenta: alto táctil y el contenido alineado a la izquierda.
const ROW = 'btn btn-ghost min-h-11 w-full justify-start gap-3 font-normal'
</script>

<template>
  <div class="flex flex-col gap-3">
    <nav aria-label="Secciones">
      <ul class="grid grid-cols-3 gap-2 sm:grid-cols-4">
        <li v-for="(item, index) in items" :key="item.to">
          <!-- El primer enlace recibe el foco al abrirse la hoja (`data-autofocus`). -->
          <NuxtLink
            :to="item.to"
            class="flex min-h-18 flex-col items-center justify-center gap-1.5 rounded-box border px-1 py-2 text-center text-sm"
            :class="isNavActive(item, route.path)
              ? 'border-primary/40 bg-primary/10 font-medium text-primary'
              : 'border-transparent hover:bg-base-200 focus-visible:bg-base-200'"
            :aria-current="isNavActive(item, route.path) ? 'page' : undefined"
            :aria-label="count(item.to) > 0 ? `${item.label}, ${pluralize(count(item.to), 'pendiente', 'pendientes')}` : undefined"
            :data-autofocus="index === 0 ? '' : undefined"
            @click="emit('navigate')"
          >
            <span class="relative flex">
              <Icon :name="item.icon" class="size-6!" aria-hidden="true" />
              <!-- El globo es visual; el contador se anuncia en el nombre del enlace («Solicitudes, 3 pendientes»). -->
              <span v-if="count(item.to) > 0" class="badge badge-primary badge-sm absolute -right-4 -top-2" aria-hidden="true">{{ count(item.to) }}</span>
            </span>
            <span>{{ item.label }}</span>
          </NuxtLink>
        </li>
      </ul>
    </nav>

    <div class="divider my-0" />

    <section class="flex flex-col gap-1" aria-label="Cuenta">
      <div v-if="profile" class="flex items-center gap-3 px-4 py-1">
        <UserAvatar :name="profile.name" />
        <p class="flex min-w-0 flex-col">
          <span class="truncate text-sm font-medium">{{ profile.name }}</span>
          <span class="truncate text-xs text-base-content/70">{{ profile.email }}</span>
        </p>
      </div>
      <NuxtLink to="/perfil" :class="ROW" @click="emit('navigate')">
        <Icon name="lucide:user" class="size-4" aria-hidden="true" />
        Mi perfil
      </NuxtLink>
      <ThemeToggle with-label :class="ROW" />
      <button type="button" :class="ROW" @click="logout">
        <Icon name="lucide:log-out" class="size-4" aria-hidden="true" />
        Cerrar sesión
      </button>
    </section>
  </div>
</template>
