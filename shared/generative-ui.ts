// Catálogo de la UI generativa del asistente (json-render): los únicos componentes y acciones que el modelo puede usar
// para dibujar interfaz dentro de una respuesta. Es el contrato entre las dos partes, por eso vive en `shared/`:
// - servidor: `generativeUiCatalog.prompt({ mode: 'inline' })` da el prompt de sistema que describe estos componentes;
// - navegador: `app/utils/generative-ui.ts` implementa cada componente con daisyUI (`defineRegistry`) y `ChatGenerativeUi`
//   pinta lo que el modelo envía.
// Todo lo que no esté aquí, el modelo no lo puede pedir. Los textos que ve la persona los escribe el modelo; los nombres y
// descripciones de este archivo solo los lee el modelo.
import { defineCatalog } from '@json-render/core'
import { schema } from '@json-render/vue/schema'
import { z } from 'zod'

const tone = z.enum(['neutral', 'primary', 'info', 'success', 'error']).nullable()

export const generativeUiCatalog = defineCatalog(schema, {
  components: {
    Stack: {
      props: z.object({
        direction: z.enum(['row', 'column']).nullable(),
        gap: z.enum(['sm', 'md', 'lg']).nullable(),
      }),
      slots: ['default'],
      description: 'Layout container that stacks its children vertically (column, default) or horizontally (row, wraps on small screens).',
    },
    Card: {
      props: z.object({
        title: z.string(),
        description: z.string().nullable(),
      }),
      slots: ['default'],
      description: 'A bordered card with a title, optional description and children. Use it to group related content.',
    },
    Heading: {
      props: z.object({ text: z.string() }),
      slots: [],
      description: 'A section heading inside a card.',
    },
    Text: {
      props: z.object({
        text: z.string(),
        muted: z.boolean().nullable(),
      }),
      slots: [],
      description: 'A paragraph of plain text. muted=true for secondary text.',
    },
    Metric: {
      props: z.object({
        label: z.string(),
        value: z.union([z.string(), z.number()]),
        hint: z.string().nullable(),
        trend: z.enum(['up', 'down', 'flat']).nullable(),
      }),
      slots: [],
      description: 'A single key number with a label and an optional hint/trend. Put several in a row Stack for a summary.',
    },
    Badge: {
      props: z.object({ label: z.string(), tone }),
      slots: [],
      description: 'A small status label.',
    },
    Progress: {
      props: z.object({
        label: z.string(),
        value: z.number().min(0).max(100),
      }),
      slots: [],
      description: 'A labelled progress bar from 0 to 100.',
    },
    ListItem: {
      props: z.object({
        title: z.string(),
        description: z.string().nullable(),
      }),
      slots: [],
      description: 'One row of a list with a title and optional description. Use inside a Stack with repeat for lists backed by state.',
    },
    Alert: {
      props: z.object({
        message: z.string(),
        tone: z.enum(['info', 'success', 'warning', 'error']).nullable(),
      }),
      slots: [],
      description: 'A message banner (info by default).',
    },
    Input: {
      props: z.object({
        label: z.string(),
        value: z.string().nullable(),
        placeholder: z.string().nullable(),
        multiline: z.boolean().nullable(),
      }),
      slots: [],
      description: 'A labelled text field. Bind value with {"$bindState":"/path"}. multiline=true for a textarea.',
    },
    Checkbox: {
      props: z.object({
        label: z.string(),
        checked: z.boolean().nullable(),
      }),
      slots: [],
      description: 'A labelled checkbox. Bind checked with {"$bindState":"/path"}.',
    },
    Button: {
      props: z.object({
        label: z.string(),
        variant: z.enum(['primary', 'outline', 'ghost']).nullable(),
      }),
      slots: [],
      description: 'A button. Emits the "press" event: bind it with on.press to an action (setState, openPage…).',
    },
  },
  actions: {
    openPage: {
      params: z.object({ path: z.string() }),
      description: 'Open a Cloudy page by its path, e.g. "/calendario", "/canciones", "/peticiones", "/soundboard", "/archivos".',
    },
  },
})

/** Rutas de Cloudy que la acción `openPage` puede abrir: solo caminos internos (`/algo`), nunca `//otro-sitio` ni URLs. */
export function isInternalPath(path: unknown): path is string {
  return typeof path === 'string' && /^\/(?!\/)[\w\-/?=&%.]*$/.test(path) && !path.includes('\\')
}
