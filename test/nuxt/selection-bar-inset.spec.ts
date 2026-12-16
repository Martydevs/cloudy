// Las cuatro barras de selección publican su alto en `--selection-bar-h` (`useSelectionBarInset`) para que `AppShell` deje
// relleno bajo `<main>`, y lo quitan al desmontarse. happy-dom no mide: el alto lo da `useElementSize` simulado.
import { afterEach, describe, expect, it } from 'vitest'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { nextTick, ref } from 'vue'
import type { Component } from 'vue'
import PrayerSelectionBar from '~/components/prayers/PrayerSelectionBar.vue'
import SongSelectionBar from '~/components/songs/SongSelectionBar.vue'
import SelectionBar from '~/components/ui/SelectionBar.vue'
import YoutubeSelectionBar from '~/components/youtube/YoutubeSelectionBar.vue'
import { selectionBarInset } from './helpers/selection-bar'

const measured = ref(119.4)
mockNuxtImport('useElementSize', () => () => ({ width: ref(0), height: measured }))

const bars: [string, Component, Record<string, unknown>][] = [
  ['SelectionBar', SelectionBar, { count: 2 }],
  ['PrayerSelectionBar', PrayerSelectionBar, { count: 2, images: 1 }],
  ['SongSelectionBar', SongSelectionBar, { count: 2 }],
  ['YoutubeSelectionBar', YoutubeSelectionBar, { count: 2 }],
]

describe('useSelectionBarInset en las barras de selección', () => {
  afterEach(() => {
    measured.value = 119.4
  })

  it.each(bars)('%s publica su alto redondeado hacia arriba y lo quita al desmontarse', async (_name, bar, props) => {
    const wrapper = await mountSuspended(bar, { props })
    expect(selectionBarInset()).toBe('120px')

    // Si la barra cambia de alto (otra fila de acciones), la variable la sigue.
    measured.value = 208
    await nextTick()
    expect(selectionBarInset()).toBe('208px')

    wrapper.unmount()
    expect(selectionBarInset()).toBe('')
  })
})
