<script setup lang="ts">
import type { FormField } from '~/components/auth/AuthForm.vue'
import { isSafeRedirect } from '#shared/validation/redirect'

definePageMeta({ layout: 'auth', access: 'guest-only' })
useHead({ title: 'Iniciar sesión · Cloudy' })

const fields: FormField[] = [
  { name: 'email', label: 'Correo electrónico', type: 'email', autocomplete: 'email', icon: 'lucide:mail' },
  { name: 'password', label: 'Contraseña', type: 'password', autocomplete: 'current-password', icon: 'lucide:lock' },
]

const route = useRoute()
const { signIn } = useAuthClient()
const loading = ref(false)
const serverError = ref('')

async function onSubmit(data: LoginForm) {
  loading.value = true
  serverError.value = ''
  try {
    const me = await signIn(data)
    if (!isActiveProfile(me?.profile)) {
      await navigateTo('/pendiente')
      return
    }
    const redirect = route.query.redirect
    await navigateTo(isSafeRedirect(redirect) ? redirect : '/')
  }
  catch (error) {
    serverError.value = authErrorMessage(error, 'No pudimos iniciar sesión. Inténtalo de nuevo.')
  }
  finally {
    loading.value = false
  }
}
</script>

<template>
  <AuthForm
    legend="Iniciar sesión"
    :fields="fields"
    :schema="loginSchema"
    submit-label="Iniciar sesión"
    :loading="loading"
    :server-error="serverError"
    @submit="onSubmit"
  >
    <template #intro>
      <p class="text-base text-base-content/70">Inicia sesión para entrar al drive del equipo.</p>
    </template>
    <template #after-password>
      <div class="flex justify-end">
        <NuxtLink to="/recuperar" class="link link-primary inline-flex min-h-11 items-center text-sm">¿Olvidaste tu contraseña?</NuxtLink>
      </div>
    </template>
    <template #footer>
      <p class="text-center">
        ¿No tienes cuenta?
        <NuxtLink to="/registro" class="link link-primary">Regístrate</NuxtLink>
      </p>
      <!-- Invitados (feature 003, FR-001): envían archivos en /upload sin cuenta. -->
      <div class="divider my-1">¿Eres invitado?</div>
      <NuxtLink to="/upload" class="btn btn-outline btn-block">
        <Icon name="lucide:cloud-upload" class="size-4" aria-hidden="true" />
        Enviar archivos
      </NuxtLink>
    </template>
  </AuthForm>
</template>
