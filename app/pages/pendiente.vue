<script setup lang="ts">
definePageMeta({ layout: 'auth', access: 'pending' })

const { profile } = useMe()
const { logout, loggingOut } = useAuthClient()
// Sondea el estado de la cuenta: al activarla un administrador, la página cambia sin recargar.
const { approved, reactivated } = useAccountWatch()
const toast = useToast()

useHead({ title: () => (approved.value ? '¡Cuenta aprobada! · Cloudy' : 'Cuenta pendiente · Cloudy') })

const content = computed(() => {
  if (approved.value) {
    return {
      icon: 'lucide:circle-check',
      tone: 'text-success',
      title: reactivated.value ? 'Tu cuenta vuelve a estar activa' : '¡Tu cuenta fue aprobada!',
      text: `Ya puedes entrar a Cloudy como ${roleLabel(profile.value?.role).toLowerCase()}.`,
    }
  }
  switch (profile.value?.status) {
    case 'disabled':
      return {
        icon: 'lucide:user-x',
        tone: 'text-primary',
        title: 'Tu cuenta fue desactivada',
        text: 'Si crees que es un error, habla con un administrador del equipo.',
      }
    case 'removed':
      return {
        icon: 'lucide:user-x',
        tone: 'text-primary',
        title: 'Tu cuenta fue eliminada',
        text: 'Ya no tienes acceso a Cloudy. Habla con un administrador si necesitas volver.',
      }
    default:
      return {
        icon: 'lucide:hourglass',
        tone: 'text-primary',
        title: 'Tu cuenta está pendiente de aprobación',
        text: 'Un administrador debe activarla y asignarte un rol. Esta página se actualiza sola: no necesitas recargarla.',
      }
  }
})

// No se redirige sola: la persona decide cuándo entrar. El foco pasa al botón para que baste con Enter.
const enterButton = useTemplateRef<HTMLButtonElement>('enterButton')
watch(approved, async (isApproved) => {
  if (!isApproved) return
  toast.success(reactivated.value ? messages.account.reactivated : messages.account.approved)
  await nextTick()
  if (!loggingOut.value) enterButton.value?.focus()
})
</script>

<template>
  <div class="flex flex-col items-center gap-4 text-center">
    <!-- Región viva presente desde el SSR: el lector de pantalla anuncia el cambio de estado. -->
    <div class="flex flex-col items-center gap-4" aria-live="polite" aria-atomic="true" data-account-state>
      <Icon :name="content.icon" class="size-12" :class="content.tone" aria-hidden="true" />
      <h1 class="text-xl font-semibold">{{ content.title }}</h1>
      <p class="text-base-content/70">{{ content.text }}</p>
    </div>
    <p v-if="profile" class="text-sm text-base-content/70">{{ profile.email }}</p>
    <button v-if="approved" ref="enterButton" type="button" class="btn btn-primary w-full" @click="navigateTo('/')">
      <Icon name="lucide:log-in" class="size-4" aria-hidden="true" />
      Entrar a Cloudy
    </button>
    <!--
      El primer cierre de sesión carga el cliente de Neon Auth y tarda: se muestra el progreso.
      `logout()` ya ignora los clics repetidos, así que no se usa `disabled` (el botón gris hacía
      ilegible el progreso) sino `aria-disabled`, que además conserva el foco.
    -->
    <button
      type="button"
      class="btn w-full"
      :aria-disabled="loggingOut || undefined"
      :aria-busy="loggingOut"
      @click="logout()"
    >
      <span v-if="loggingOut" class="loading loading-spinner loading-sm" aria-hidden="true" />
      <Icon v-else name="lucide:log-out" class="size-4" aria-hidden="true" />
      {{ loggingOut ? 'Cerrando sesión…' : 'Cerrar sesión' }}
    </button>
  </div>
</template>
