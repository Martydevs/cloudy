// US4 — Gestión de usuarios (solo administrador) y registro de actividad.
import { createPage, setup } from '@nuxt/test-utils/e2e'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Page } from 'playwright-core'
import { E2E_URL, email, ensureAccount, login, setProfile, signedInAs, testSql, waitForHydration } from './setup/fixtures'

await setup({ host: E2E_URL, browser: true })

describe('US4 · gestión de usuarios', () => {
  const member = { name: 'Luis Pendiente', email: email('us4-member') }
  let adminPage: Page
  let adminEmail = ''

  const memberRow = () => adminPage.getByRole('row').filter({ hasText: member.email })

  beforeAll(async () => {
    await ensureAccount(member)
    await setProfile(member.email, { status: 'pending', role: null })
    adminPage = await createPage()
    adminEmail = (await signedInAs(adminPage, 'admin', 'us4-admin')).email
  })

  it('el pendiente aparece destacado, con el contador en el menú, se activa como editor y su página lo anuncia sin recargar', async () => {
    // La persona entra antes de la activación y se queda esperando en /pendiente.
    const memberPage = await createPage()
    await login(memberPage, member)
    expect(new URL(memberPage.url()).pathname).toBe('/pendiente')
    await expect.poll(() => memberPage.getByRole('heading', { name: 'Tu cuenta está pendiente de aprobación' }).isVisible()).toBe(true)

    // El contador llega por el pulso (≤ 5 s).
    await expect.poll(() => adminPage.getByRole('link', { name: /Usuarios/ }).innerText(), { timeout: 10_000 }).toMatch(/\d/)

    await adminPage.goto(`${E2E_URL}/usuarios`)
    await waitForHydration(adminPage)
    await expect.poll(() => memberRow().isVisible()).toBe(true)
    expect(await memberRow().getByText('Pendiente', { exact: true }).isVisible()).toBe(true)

    await memberRow().getByLabel(`Rol para ${member.name}`).selectOption('editor')
    await memberRow().getByRole('button', { name: 'Activar' }).click()
    await expect.poll(() => adminPage.getByText('ya puede entrar como editor').isVisible()).toBe(true)
    await expect.poll(() => memberRow().getByText('Activo', { exact: true }).isVisible()).toBe(true)

    // Su página sondea el estado de la cuenta (≤ 5 s): cambia sola, sin recargar ni volver a iniciar sesión.
    await expect.poll(() => memberPage.getByRole('heading', { name: '¡Tu cuenta fue aprobada!' }).isVisible(), { timeout: 10_000 }).toBe(true)
    expect(await memberPage.getByText('Ya puedes entrar a Cloudy como editor.').isVisible()).toBe(true)
    // No se redirige sola: la persona decide cuándo entrar.
    expect(new URL(memberPage.url()).pathname).toBe('/pendiente')
    const enter = memberPage.getByRole('button', { name: 'Entrar a Cloudy' })
    await expect.poll(() => enter.evaluate(el => el === document.activeElement)).toBe(true)
    await enter.click()
    await memberPage.waitForURL(url => url.pathname === '/')
    await expect.poll(() => memberPage.getByRole('link', { name: 'Archivos' }).first().isVisible()).toBe(true)
    await memberPage.close()
  })

  it('al desactivarlo, el editor termina en /pendiente en segundos', async () => {
    const memberPage = await createPage()
    await login(memberPage, member)
    await expect.poll(() => memberPage.getByRole('link', { name: 'Archivos' }).first().isVisible()).toBe(true)

    await memberRow().getByRole('button', { name: 'Desactivar' }).click()
    await expect.poll(() => memberRow().getByText('Desactivado', { exact: true }).isVisible()).toBe(true)
    // El pulso del editor responde 403 y lo lleva a /pendiente sin que navegue.
    await memberPage.waitForURL(url => url.pathname === '/pendiente', { timeout: 10_000 })
    await expect.poll(() => memberPage.getByText('desactivada').isVisible()).toBe(true)

    await memberRow().getByRole('button', { name: 'Reactivar' }).click()
    await expect.poll(() => memberRow().getByText('Activo', { exact: true }).isVisible()).toBe(true)
    // La página desactivada también sondea: al reactivarla, lo dice sin recargar.
    await expect.poll(() => memberPage.getByRole('heading', { name: 'Tu cuenta vuelve a estar activa' }).isVisible(), { timeout: 10_000 }).toBe(true)
    await memberPage.close()
  })

  it('cambia el rol de editor a admin y de vuelta', async () => {
    await memberRow().getByLabel(`Rol de ${member.name}`).selectOption('admin')
    await expect.poll(() => adminPage.getByText(`${member.name} ahora es administrador`).isVisible()).toBe(true)
    await expect.poll(() => memberRow().locator('.badge', { hasText: 'Administrador' }).isVisible()).toBe(true)
    await memberRow().getByLabel(`Rol de ${member.name}`).selectOption('editor')
    await expect.poll(() => memberRow().locator('.badge', { hasText: 'Editor' }).isVisible()).toBe(true)
  })

  it('selección múltiple: desactiva dos cuentas de prueba, les cambia el rol y avisa cuando frena la regla del último administrador', async () => {
    const extras = [
      { name: 'Lote Uno', email: email('us4-batch-1') },
      { name: 'Lote Dos', email: email('us4-batch-2') },
    ]
    for (const account of extras) {
      await ensureAccount(account)
      await setProfile(account.email, { status: 'active', role: 'editor' })
    }
    // En la rama de pruebas este administrador queda como el único activo, para comprobar el guard.
    await testSql()`UPDATE profiles SET role = 'editor', updated_at = now() WHERE role = 'admin' AND status = 'active' AND email <> ${adminEmail}`
    await adminPage.reload()
    await waitForHydration(adminPage)

    const rowOf = (account: { email: string }) => adminPage.getByRole('row').filter({ hasText: account.email })
    const bar = adminPage.getByRole('region', { name: 'Selección' })
    const select = async (names: string[]) => {
      for (const name of names) await adminPage.getByRole('checkbox', { name: `Seleccionar a ${name}`, exact: true }).check()
      await expect.poll(() => bar.getByText(`${names.length} seleccionados`).isVisible()).toBe(true)
    }
    await expect.poll(() => rowOf(extras[0]!).count()).toBe(1)
    expect(await bar.count()).toBe(0)

    // Cambiar rol: las dos pasan a administrador con una sola acción.
    await select(extras.map(account => account.name))
    await bar.getByRole('button', { name: 'Cambiar rol' }).click()
    await adminPage.getByRole('menuitem', { name: 'Administrador' }).click()
    await expect.poll(() => adminPage.getByText('2 cuentas actualizadas.').isVisible()).toBe(true)
    for (const account of extras) await expect.poll(() => rowOf(account).locator('.badge', { hasText: 'Administrador' }).isVisible()).toBe(true)
    await expect.poll(() => bar.count()).toBe(0)

    // Desactivar a otras personas no pregunta; la selección se limpia y el estado cambia en la lista.
    await select(extras.map(account => account.name))
    await bar.getByRole('button', { name: 'Desactivar' }).click()
    await expect.poll(() => adminPage.getByText('2 cuentas actualizadas.').last().isVisible()).toBe(true)
    for (const account of extras) await expect.poll(() => rowOf(account).getByText('Desactivado', { exact: true }).isVisible()).toBe(true)
    const stored = await testSql().query('SELECT status FROM profiles WHERE email = ANY($1::text[])', [extras.map(account => account.email)])
    expect(stored.map(row => row.status)).toEqual(['disabled', 'disabled'])

    // El único administrador activo se incluye a sí mismo: se confirma, y el guard lo salta con su motivo.
    const selfName = (await testSql()`SELECT name FROM profiles WHERE email = ${adminEmail}`)[0]!.name as string
    await adminPage.getByRole('checkbox', { name: `Seleccionar a ${selfName}`, exact: true }).check()
    await expect.poll(() => bar.getByText('1 seleccionado').isVisible()).toBe(true)
    await bar.getByRole('button', { name: 'Desactivar' }).click()
    await adminPage.getByRole('button', { name: 'Desactivar mi cuenta' }).click()
    await expect.poll(() => adminPage.getByText('0 cuentas actualizadas. 1 no se cambió: debe existir al menos un administrador activo.').isVisible()).toBe(true)
    await expect.poll(() => adminPage.getByRole('row').filter({ hasText: adminEmail }).getByText('Activo', { exact: true }).isVisible()).toBe(true)

    // Eliminar pide confirmación y deja el registro de actividad de cada cuenta.
    await select(extras.map(account => account.name))
    await bar.getByRole('button', { name: 'Eliminar' }).click()
    const dialog = adminPage.getByRole('dialog', { name: '¿Eliminar 2 cuentas?' })
    await expect.poll(() => dialog.isVisible()).toBe(true)
    await dialog.getByRole('button', { name: 'Eliminar cuentas' }).click()
    for (const account of extras) await expect.poll(() => rowOf(account).count()).toBe(0)
    const logged = await testSql().query(
      `SELECT action, target_label FROM activity_log WHERE target_label = ANY($1::text[]) AND action IN ('user.role_change', 'user.disable', 'user.remove')`,
      [extras.map(account => account.name)],
    )
    expect(logged.map(row => `${row.action}:${row.target_label}`).sort()).toEqual(
      extras.flatMap(account => ['user.disable', 'user.remove', 'user.role_change'].map(action => `${action}:${account.name}`)).sort(),
    )
  })

  it('el único administrador activo no puede desactivarse ni quitarse el rol', async () => {
    // Otros archivos de prueba pueden haber creado admins: en la rama de pruebas se convierten en editores.
    await testSql()`UPDATE profiles SET role = 'editor', updated_at = now() WHERE role = 'admin' AND status = 'active' AND email <> ${adminEmail}`
    const selfRow = adminPage.getByRole('row').filter({ hasText: adminEmail })
    await selfRow.getByRole('button', { name: 'Desactivar' }).click()
    // Sobre la propia cuenta se pide confirmación antes de desactivar.
    await adminPage.getByRole('button', { name: 'Desactivar mi cuenta' }).click()
    await expect.poll(() => adminPage.getByText('Debe existir al menos un administrador activo').isVisible()).toBe(true)
    await expect.poll(() => selfRow.getByText('Activo', { exact: true }).isVisible()).toBe(true)
  })

  it('al eliminarlo, el usuario ve el aviso de cuenta eliminada', async () => {
    const memberPage = await createPage()
    await login(memberPage, member)

    await memberRow().getByRole('button', { name: `Eliminar a ${member.name}` }).click()
    await adminPage.getByRole('button', { name: 'Eliminar cuenta' }).click()
    await expect.poll(() => adminPage.getByText(`La cuenta de ${member.name} fue eliminada`).isVisible()).toBe(true)
    await expect.poll(() => memberRow().count()).toBe(0)

    await memberPage.waitForURL(url => url.pathname === '/pendiente', { timeout: 10_000 })
    await expect.poll(() => memberPage.getByText('Tu cuenta fue eliminada').isVisible()).toBe(true)
    await memberPage.close()
  })

  it('/actividad lista la activación y el cambio de rol', async () => {
    await adminPage.goto(`${E2E_URL}/actividad`)
    await waitForHydration(adminPage)
    const list = adminPage.getByRole('list', { name: 'Actividad' })
    await expect.poll(() => list.getByText(`activó la cuenta de ${member.name}`).first().isVisible()).toBe(true)
    await expect.poll(() => list.getByText(`cambió el rol de ${member.name}`).first().isVisible()).toBe(true)
    await adminPage.getByLabel('Acción').selectOption('user.remove')
    await expect.poll(() => list.getByText(`eliminó la cuenta de ${member.name}`).isVisible()).toBe(true)
    await adminPage.close()
  })
})
