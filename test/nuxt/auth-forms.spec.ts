import { describe, expect, it, vi } from 'vitest'
import { h } from 'vue'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import type { VueWrapper } from '@vue/test-utils'
import AuthForm from '~/components/auth/AuthForm.vue'
import { loginSchema, registerSchema } from '~/utils/form-schemas'
import { flush } from './helpers/api'
import LoginPage from '~/pages/login.vue'
import RegistroPage from '~/pages/registro.vue'
import RestablecerPage from '~/pages/restablecer.vue'

function field(wrapper: VueWrapper, label: string) {
  const labelEl = wrapper.findAll('label').find(l => l.text().trim() === label)
  if (!labelEl) throw new Error(`No hay campo con la etiqueta "${label}"`)
  return wrapper.get(`#${labelEl.attributes('for')}`)
}

async function fillAndBlur(wrapper: VueWrapper, label: string, value: string) {
  const input = field(wrapper, label)
  await input.setValue(value)
  await input.trigger('blur')
}

// Fuera de una plantilla `mountSuspended` no infiere el genérico de AuthForm: se pasa como registro de textos.

function submitButton(wrapper: VueWrapper) {
  return wrapper.get('button[type="submit"]')
}

describe('formulario de registro', () => {
  it('muestra errores en línea y deshabilita el envío', async () => {
    const wrapper = await mountSuspended(RegistroPage)
    await fillAndBlur(wrapper, 'Correo electrónico', 'ana@')
    await fillAndBlur(wrapper, 'Contraseña', '1234')
    await fillAndBlur(wrapper, 'Confirmar contraseña', '9999')

    expect(wrapper.text()).toContain('Escribe un correo electrónico válido')
    expect(wrapper.text()).toContain('Debe tener al menos 8 caracteres')
    expect(field(wrapper, 'Correo electrónico').attributes('aria-invalid')).toBe('true')
    expect(submitButton(wrapper).attributes('disabled')).toBeDefined()
  })

  it('confirmación distinta', async () => {
    const wrapper = await mountSuspended(RegistroPage)
    await fillAndBlur(wrapper, 'Nombre', 'Ana')
    await fillAndBlur(wrapper, 'Correo electrónico', 'ana@iglesia.org')
    await fillAndBlur(wrapper, 'Contraseña', '12345678')
    await fillAndBlur(wrapper, 'Confirmar contraseña', '12345679')
    expect(wrapper.text()).toContain('Las contraseñas no coinciden')
    expect(submitButton(wrapper).attributes('disabled')).toBeDefined()

    await fillAndBlur(wrapper, 'Confirmar contraseña', '12345678')
    expect(wrapper.text()).not.toContain('Las contraseñas no coinciden')
    expect(submitButton(wrapper).attributes('disabled')).toBeUndefined()
  })

  it('no muestra errores antes de que el usuario toque los campos', async () => {
    const wrapper = await mountSuspended(RegistroPage)
    expect(wrapper.text()).not.toContain('Este campo es obligatorio')
    expect(submitButton(wrapper).attributes('disabled')).toBeUndefined()
  })

  it('al enviar vacío marca todos los campos', async () => {
    const wrapper = await mountSuspended(RegistroPage)
    await wrapper.get('form').trigger('submit')
    expect(wrapper.findAll('[aria-invalid="true"]')).toHaveLength(4)
  })
})

describe('regresión: envío antes de hidratar', () => {
  it('el formulario nunca se envía por GET (la contraseña no puede acabar en la URL)', async () => {
    for (const page of [RegistroPage, LoginPage]) {
      const wrapper = await mountSuspended(page)
      expect(wrapper.get('form').attributes('method')).toBe('post')
    }
  })

  it('el botón de envío se habilita al montarse la app', async () => {
    const wrapper = await mountSuspended(LoginPage)
    expect(submitButton(wrapper).attributes('disabled')).toBeUndefined()
  })
})

describe('formulario de inicio de sesión', () => {
  it('valida el correo en línea', async () => {
    const wrapper = await mountSuspended(LoginPage)
    await fillAndBlur(wrapper, 'Correo electrónico', 'no-es-correo')
    expect(wrapper.text()).toContain('Escribe un correo electrónico válido')
    expect(submitButton(wrapper).attributes('disabled')).toBeDefined()
  })
})

describe('AuthForm', () => {
  const loginFields = [
    { name: 'email', label: 'Correo electrónico', type: 'email' as const },
    { name: 'password', label: 'Contraseña', type: 'password' as const },
  ]

  // Regresión: las páginas de acceso no tenían encabezado de página, solo la leyenda del grupo (WCAG 1.3.1).
  it('el título es un h1 dentro de la leyenda en las páginas de acceso, y un h2 si se pide', async () => {
    for (const page of [LoginPage, RegistroPage]) {
      const wrapper = await mountSuspended(page)
      expect(wrapper.findAll('h1')).toHaveLength(1)
      expect(wrapper.get('legend h1').text()).toBe(wrapper.get('legend').text())
    }
    const nested = await mountSuspended(AuthForm, {
      props: { legend: 'Cambiar contraseña', fields: loginFields, schema: loginSchema, submitLabel: 'Guardar', headingLevel: 2 },
    })
    expect(nested.find('h1').exists()).toBe(false)
    expect(nested.get('legend h2').text()).toBe('Cambiar contraseña')
  })

  it('no marca errores mientras se escribe, solo al salir del campo', async () => {
    const wrapper = await mountSuspended(RegistroPage)
    const email = field(wrapper, 'Correo electrónico')
    await email.setValue('ana@')
    expect(wrapper.text()).not.toContain('Escribe un correo electrónico válido')
    expect(email.attributes('aria-invalid')).toBeUndefined()
    await email.trigger('blur')
    expect(wrapper.text()).toContain('Escribe un correo electrónico válido')
    expect(email.attributes('aria-describedby')).toBe(wrapper.get('p.text-error').attributes('id'))
  })

  it('al enviar con errores enfoca el primer campo inválido y no emite', async () => {
    const wrapper = await mountSuspended(AuthForm, {
      props: { legend: 'Crear cuenta', fields: [
        { name: 'name', label: 'Nombre' },
        { name: 'email', label: 'Correo electrónico', type: 'email' as const },
        { name: 'password', label: 'Contraseña', type: 'password' as const },
        { name: 'confirm', label: 'Confirmar contraseña', type: 'password' as const },
      ], schema: registerSchema, submitLabel: 'Crear cuenta', initial: { name: 'Ana' } },
      attachTo: document.body,
    })
    await field(wrapper, 'Contraseña').setValue('12345678')
    await wrapper.get('form').trigger('submit')
    await flush()
    expect(document.activeElement).toBe(field(wrapper, 'Correo electrónico').element)
    expect(wrapper.emitted('submit')).toBeUndefined()
    wrapper.unmount()
  })

  // Regresión: al enviar con Enter el foco queda en el último campo; la página navega, el formulario se desmonta y el navegador
  // dispara `blur` sobre ese input cuando Regle ya liberó su estado. Salía «Cannot read properties of undefined (reading
  // 'password' / 'confirm')» en el overlay de desarrollo.
  it('al desmontarse con el foco en un campo, el `blur` del navegador no lanza errores', async () => {
    const errors: unknown[] = []
    const nuxtApp = useNuxtApp()
    const stop = nuxtApp.hook('vue:error', error => void errors.push(error))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const wrapper = await mountSuspended(AuthForm, {
      props: { legend: 'Iniciar sesión', fields: loginFields, schema: loginSchema, submitLabel: 'Entrar' },
      attachTo: document.body,
    })
    const input = field(wrapper, 'Contraseña').element
    wrapper.unmount()
    input.dispatchEvent(new Event('blur'))
    await flush()
    stop()
    const unhandled = warn.mock.calls.filter(call => String(call[0]).includes('Unhandled error'))
    warn.mockRestore()
    expect(errors).toEqual([])
    expect(unhandled).toEqual([])
  })

  it('emite los datos como el servidor: recorta, correo en minúsculas y contraseña intacta', async () => {
    const wrapper = await mountSuspended(AuthForm, {
      props: { legend: 'Iniciar sesión', fields: loginFields, schema: loginSchema, submitLabel: 'Entrar' },
    })
    await field(wrapper, 'Correo electrónico').setValue('  Ana@Iglesia.ORG ')
    await field(wrapper, 'Contraseña').setValue(' clave ')
    await wrapper.get('form').trigger('submit')
    await flush()
    expect(wrapper.emitted('submit')).toEqual([[{ email: 'ana@iglesia.org', password: ' clave ' }]])
  })
})

describe('formulario de restablecer contraseña', () => {
  it('exige mínimo 8 caracteres y confirmación igual', async () => {
    const wrapper = await mountSuspended(RestablecerPage, { route: '/restablecer?token=abc' })
    await fillAndBlur(wrapper, 'Nueva contraseña', '123')
    await fillAndBlur(wrapper, 'Confirmar contraseña', '456')
    expect(wrapper.text()).toContain('Debe tener al menos 8 caracteres')
    expect(wrapper.text()).toContain('Las contraseñas no coinciden')
    expect(submitButton(wrapper).attributes('disabled')).toBeDefined()
  })
})

describe('AuthForm: íconos y mostrar la contraseña (cambio rediseno-pantallas-acceso)', () => {
  const fields = [
    { name: 'email', label: 'Correo electrónico', type: 'email' as const, icon: 'lucide:mail' },
    { name: 'password', label: 'Contraseña', type: 'password' as const, icon: 'lucide:lock' },
    { name: 'confirm', label: 'Confirmar contraseña', type: 'password' as const },
  ]
  const mountForm = (options: Record<string, unknown> = {}) => mountSuspended(AuthForm, {
    props: { legend: 'Crear cuenta', fields, schema: registerSchema, submitLabel: 'Crear cuenta' },
    ...options,
  })
  const toggle = (wrapper: VueWrapper, name: string) => wrapper.get(`button[aria-label="${name}"]`)

  it('el ícono es decorativo y el campo conserva su etiqueta y su clase', async () => {
    const wrapper = await mountForm()
    const icons = wrapper.findAll('[data-field-icon]')
    expect(icons).toHaveLength(2)
    for (const icon of icons) expect(icon.attributes('aria-hidden')).toBe('true')
    const email = field(wrapper, 'Correo electrónico')
    expect(email.classes()).toEqual(expect.arrayContaining(['input', 'w-full', 'ps-11']))
    // Sin ícono no hay sangría.
    expect(field(wrapper, 'Confirmar contraseña').classes()).not.toContain('ps-11')
  })

  it('cada contraseña tiene su propio botón, con un nombre distinto', async () => {
    const wrapper = await mountForm()
    const password = toggle(wrapper, 'Mostrar contraseña')
    const confirm = toggle(wrapper, 'Mostrar confirmar contraseña')
    for (const button of [password, confirm]) {
      expect(button.attributes('type')).toBe('button')
      expect(button.attributes('aria-pressed')).toBe('false')
    }
    expect(password.attributes('aria-controls')).toBe(field(wrapper, 'Contraseña').attributes('id'))
    expect(wrapper.findAll('button[aria-label^="Mostrar"]')).toHaveLength(2)
  })

  it('muestra y oculta solo su campo, conserva el valor y no envía', async () => {
    const wrapper = await mountForm()
    await field(wrapper, 'Contraseña').setValue('secreta-123')

    await toggle(wrapper, 'Mostrar contraseña').trigger('click')
    expect(field(wrapper, 'Contraseña').attributes('type')).toBe('text')
    expect((field(wrapper, 'Contraseña').element as HTMLInputElement).value).toBe('secreta-123')
    expect(field(wrapper, 'Confirmar contraseña').attributes('type')).toBe('password')
    const pressed = toggle(wrapper, 'Ocultar contraseña')
    expect(pressed.attributes('aria-pressed')).toBe('true')
    expect(wrapper.emitted('submit')).toBeUndefined()

    await pressed.trigger('click')
    expect(field(wrapper, 'Contraseña').attributes('type')).toBe('password')
    expect(toggle(wrapper, 'Mostrar contraseña').attributes('aria-pressed')).toBe('false')
  })

  it('pulsarlo no quita el foco del campo (no dispara la validación por blur)', async () => {
    const wrapper = await mountForm()
    const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    toggle(wrapper, 'Mostrar contraseña').element.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
  })

  it('al volver a montarse la contraseña vuelve a estar oculta', async () => {
    const first = await mountForm()
    await toggle(first, 'Mostrar contraseña').trigger('click')
    expect(field(first, 'Contraseña').attributes('type')).toBe('text')
    first.unmount()
    const second = await mountForm()
    expect(field(second, 'Contraseña').attributes('type')).toBe('password')
    expect(toggle(second, 'Mostrar contraseña').attributes('aria-pressed')).toBe('false')
  })

  it('la ranura after-<campo> va justo después de ese campo', async () => {
    const wrapper = await mountForm({ slots: { 'after-password': () => h('a', { href: '/recuperar' }, 'Olvidé la contraseña') } })
    const link = wrapper.get('a[href="/recuperar"]').element
    const password = field(wrapper, 'Contraseña').element
    const confirm = field(wrapper, 'Confirmar contraseña').element
    expect(password.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(link.compareDocumentPosition(confirm) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('el título grande es solo para las páginas de acceso; en Mi perfil (h2) queda como antes', async () => {
    const page = await mountForm()
    expect(page.get('legend').classes()).toEqual(expect.arrayContaining(['text-2xl', 'font-bold']))
    const nested = await mountForm({
      props: { legend: 'Cambiar contraseña', fields, schema: registerSchema, submitLabel: 'Guardar', headingLevel: 2 },
    })
    expect(nested.get('legend').classes()).toContain('text-xl')
    expect(nested.get('legend').classes()).not.toContain('text-2xl')
  })
})
