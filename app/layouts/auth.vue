<!--
  Marco de las páginas de acceso (login, registro, recuperar, restablecer, pendiente). Bajo `lg` solo la columna del
  formulario. Desde `lg`, paisaje + formulario: 70/30 exacto desde 1280 px; entre 1024 y 1279 px el formulario no baja de
  24 rem. En el DOM el formulario va primero (teclado y lectores llegan directo); el paisaje se coloca delante con
  `order-first`, es decorativo y no tiene nada enfocable. Los avisos viven en la columna del formulario.
-->
<template>
  <div class="min-h-dvh bg-base-100 lg:grid lg:grid-cols-[minmax(0,7fr)_minmax(24rem,3fr)]">
    <main id="contenido" class="flex min-h-dvh min-w-0 flex-col px-4 py-4 sm:px-8 lg:px-10">
      <AppToast />
      <div class="flex items-center justify-between gap-2">
        <NuxtLink to="/" class="rounded-field" aria-label="Cloudy, ir al inicio">
          <AppLogo />
        </NuxtLink>
        <ThemeToggle />
      </div>
      <div class="flex flex-1 flex-col justify-center py-8">
        <div class="mx-auto w-full max-w-md">
          <slot />
        </div>
      </div>
    </main>
    <AuthHero class="hidden lg:sticky lg:top-0 lg:order-first lg:block lg:h-dvh" />
  </div>
</template>
