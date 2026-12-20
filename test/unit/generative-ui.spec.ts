// Catálogo de la UI generativa del asistente (`shared/generative-ui.ts`): qué rutas puede abrir `openPage`, qué specs
// acepta y qué le dice el prompt de sistema al modelo.
import { describe, expect, it } from 'vitest'
import { compileSpecStream } from '@json-render/core'
import { generativeUiCatalog, isInternalPath } from '#shared/generative-ui'

const line = (path: string, value: unknown) => JSON.stringify({ op: 'add', path, value })

describe('isInternalPath', () => {
  it('acepta solo caminos de Cloudy', () => {
    for (const path of ['/calendario', '/peticiones?vista=lista', '/archivos/ver/abc-123', '/']) expect(isInternalPath(path)).toBe(true)
    for (const path of ['//evil.example', 'https://evil.example', 'calendario', '/\\evil', 'javascript:alert(1)', '', 42, null, undefined]) {
      expect(isInternalPath(path)).toBe(false)
    }
  })
})

describe('generativeUiCatalog', () => {
  it('declara los componentes y la acción propia', () => {
    expect(generativeUiCatalog.componentNames).toEqual(expect.arrayContaining([
      'Stack', 'Card', 'Heading', 'Text', 'Metric', 'Badge', 'Progress', 'ListItem', 'Alert', 'Input', 'Checkbox', 'Button',
    ]))
    expect(generativeUiCatalog.actionNames).toContain('openPage')
  })

  it('valida un spec correcto y rechaza tipos o props fuera del catálogo', () => {
    const ok = compileSpecStream([
      line('/root', 'card'),
      line('/elements/card', { type: 'Card', props: { title: 'Semana', description: null }, children: ['m'] }),
      line('/elements/m', { type: 'Metric', props: { label: 'Peticiones', value: 3, hint: null, trend: 'up' }, children: [] }),
    ].join('\n'))
    expect(generativeUiCatalog.validate(ok).success).toBe(true)

    const unknownType = compileSpecStream([
      line('/root', 'x'),
      line('/elements/x', { type: 'Iframe', props: { src: 'https://evil.example' }, children: [] }),
    ].join('\n'))
    expect(generativeUiCatalog.validate(unknownType).success).toBe(false)

    const badProp = compileSpecStream([
      line('/root', 'b'),
      line('/elements/b', { type: 'Badge', props: { label: 'x', tone: 'rainbow' }, children: [] }),
    ].join('\n'))
    expect(generativeUiCatalog.validate(badProp).success).toBe(false)
  })

  it('el prompt en modo inline describe el formato, los componentes y la acción', () => {
    const prompt = generativeUiCatalog.prompt({ mode: 'inline' })
    expect(prompt).toContain('```spec')
    expect(prompt).toContain('- Metric:')
    expect(prompt).toContain('openPage')
  })
})
