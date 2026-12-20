<script setup lang="ts">
// Menú lateral del asistente (desde `lg`): el mismo armazón de `AppSidebar` (logo, contraer al riel y la cuenta al pie,
// con su menú) pero, en lugar de las secciones del panel, «Nuevo chat», «Volver a Cloudy» y «Recientes». Contraído solo
// quedan los dos accesos como iconos con su nombre accesible y su aviso; «Recientes» vuelve al expandir.
const props = defineProps<{ collapsed: boolean }>()
const emit = defineEmits<{ toggleCollapse: [] }>()

const route = useRoute()
const LINKS = [
  { to: '/asistente', label: messages.assistant.newChat, icon: 'lucide:square-pen' },
  { to: '/', label: messages.assistant.backToCloudy, icon: 'lucide:arrow-left' },
] as const
</script>

<template>
  <AppSidebar :collapsed="props.collapsed" @toggle-collapse="emit('toggleCollapse')">
    <template #nav="{ collapsed, focusRing, showTip, hideTip, navigate }">
      <nav aria-label="Asistente" class="flex min-h-0 flex-1 flex-col gap-2 overflow-x-clip" @scroll.capture="hideTip()">
        <ul class="menu w-full shrink-0 gap-1 p-0" :class="{ 'items-center': collapsed }">
          <li
            v-for="link in LINKS"
            :key="link.to"
            @mouseenter="showTip($event, link.label)"
            @mouseleave="hideTip()"
            @focusin="showTip($event, link.label)"
            @focusout="hideTip"
          >
            <NuxtLink
              :to="link.to"
              :class="[
                focusRing,
                collapsed ? 'size-11 place-content-center! p-0!' : '!flex min-h-11 items-center gap-3 px-3',
                { 'menu-active': link.to === '/asistente' && route.path === '/asistente' },
              ]"
              :aria-current="link.to === '/asistente' && route.path === '/asistente' ? 'page' : undefined"
              :aria-label="collapsed ? link.label : undefined"
              @click="navigate()"
            >
              <Icon :name="link.icon" :class="collapsed ? 'size-6!' : 'size-5!'" aria-hidden="true" />
              <span v-if="!collapsed" class="flex-1">{{ link.label }}</span>
            </NuxtLink>
          </li>
        </ul>
        <AssistantRecents v-if="!collapsed" class="min-h-0 flex-1" @navigate="navigate()" />
      </nav>
    </template>
  </AppSidebar>
</template>
