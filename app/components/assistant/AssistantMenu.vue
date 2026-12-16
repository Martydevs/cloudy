<script setup lang="ts">
// Menú del asistente bajo `lg`, dentro de la hoja inferior (`BottomDrawer`): «Nuevo chat» (recibe el foco al abrir),
// «Volver a Cloudy», «Recientes» (el chat abierto marcado) y la cuenta, como en `AppMobileMenu`. Sin las secciones del
// panel. Las filas de «Recientes» abren su menú dentro de la hoja (nada pintado en `body` se puede pulsar bajo el diálogo).
const emit = defineEmits<{ navigate: [], ready: [] }>()
onMounted(() => emit('ready'))

const route = useRoute()
const { profile } = useMe()
const { logout } = useAuthClient()

const ROW = 'btn btn-ghost min-h-11 w-full justify-start gap-3 font-normal'
</script>

<template>
  <div class="flex flex-col gap-3">
    <nav aria-label="Asistente" class="flex flex-col gap-1">
      <NuxtLink
        to="/asistente"
        :class="[ROW, route.path === '/asistente' ? 'btn-active text-primary' : '']"
        :aria-current="route.path === '/asistente' ? 'page' : undefined"
        data-autofocus
        @click="emit('navigate')"
      >
        <Icon name="lucide:square-pen" class="size-5" aria-hidden="true" />
        {{ messages.assistant.newChat }}
      </NuxtLink>
      <NuxtLink to="/" :class="ROW" @click="emit('navigate')">
        <Icon name="lucide:arrow-left" class="size-5" aria-hidden="true" />
        {{ messages.assistant.backToCloudy }}
      </NuxtLink>
      <AssistantRecents :floating="false" class="max-h-[40dvh]" @navigate="emit('navigate')" />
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
