<script setup lang="ts">
// Aviso dentro de la conversación (port de `SystemMessage` de prompt-kit): informativo (`action`), error o advertencia, con
// borde (`fill` apagado) o relleno suave, icono propio u oculto y un botón opcional (`cta` → evento `cta`). El texto
// siempre es `base-content`: el color va en el borde, el relleno y el icono (`warning` nunca como color de texto).
const props = withDefaults(defineProps<{
  variant?: 'action' | 'error' | 'warning'
  fill?: boolean
  /** Icono lucide propio. */
  icon?: string
  hideIcon?: boolean
  /** Texto del botón; sin él no hay botón. */
  cta?: string
}>(), { variant: 'action', fill: false, icon: undefined, hideIcon: false, cta: undefined })
const emit = defineEmits<{ cta: [] }>()

// Clases completas: Tailwind solo ve literales.
const LOOKS = {
  action: { outline: 'border-base-300', fill: 'border-transparent bg-base-200', icon: 'lucide:info', tone: 'text-info' },
  error: { outline: 'border-error', fill: 'border-transparent bg-error/10', icon: 'lucide:circle-alert', tone: 'text-error' },
  warning: { outline: 'border-warning', fill: 'border-transparent bg-warning/20', icon: 'lucide:triangle-alert', tone: 'text-base-content' },
} as const
const look = computed(() => LOOKS[props.variant])
</script>

<template>
  <div class="flex flex-row items-center gap-3 rounded-box border py-2 pl-3 pr-2" :class="fill ? look.fill : look.outline">
    <div class="flex flex-1 flex-row items-center gap-3 leading-normal">
      <span v-if="!hideIcon" class="flex h-lh shrink-0 items-center justify-center self-start" :class="look.tone" aria-hidden="true">
        <Icon :name="icon ?? look.icon" class="size-4" />
      </span>
      <div class="min-w-0 flex-1 py-1 text-sm">
        <slot />
      </div>
    </div>
    <button v-if="cta" type="button" class="btn btn-primary shrink-0" @click="emit('cta')">{{ cta }}</button>
  </div>
</template>
