import { expect, type Page, test } from '@playwright/test';

async function open(page: Page, section: string, scenario = 'normal') {
  await page.goto(`/?escenario=${scenario}`);
  await goTo(page, section);
}

const goTo = (page: Page, section: string) =>
  page
    .getByRole('navigation', { name: 'Secciones' })
    .getByRole('button', { name: section, exact: true })
    .click();

async function openClient(page: Page, scenario = 'normal', name = 'Gabriela Ficticia Núñez') {
  await open(page, 'Contactos', scenario);
  await page.getByRole('button', { name }).click();
  await expect(page.getByRole('heading', { name })).toBeVisible();
}

const openRoutine = async (page: Page) => {
  await open(page, 'Rutinas');
  await page.getByRole('button', { name: 'Torso y pierna', exact: true }).click();
  await expect(page.getByLabel('Nombre de la rutina')).toHaveValue('Torso y pierna');
};

const rows = (page: Page) => page.getByRole('button', { name: /^Subir / });

test('arma una rutina, corrige errores y guarda con Ctrl+S', async ({ page }) => {
  await open(page, 'Rutinas');
  await page.getByRole('button', { name: 'Crear rutina' }).click();
  await page.getByRole('searchbox').fill('press banca');
  await page
    .getByRole('button', { name: /Press de banca/ })
    .first()
    .click();
  await page.keyboard.press('Control+s');
  await expect(page.getByLabel('Nombre de la rutina')).toBeFocused();
  await page.getByLabel('Nombre de la rutina').fill('Rutina nueva');
  await page.keyboard.press('Control+s');
  const sets = page.getByLabel('Series de Press de banca');
  await expect(sets).toBeFocused();
  await expect(sets).toHaveAttribute('aria-invalid', 'true');
  await sets.fill('3');
  await page.getByLabel('Repeticiones, mínimo de Press de banca').fill('8');
  await page.getByLabel('Descanso en segundos de Press de banca').fill('90');
  await page.keyboard.press('Control+s');
  await expect(page.getByText('Guardado', { exact: false }).first()).toBeVisible();
  await goTo(page, 'Dietas');
  await goTo(page, 'Rutinas');
  await expect(page.getByRole('button', { name: 'Rutina nueva', exact: true })).toBeVisible();
});

test('quita, deshace y avisa antes de salir con cambios', async ({ page }) => {
  await openRoutine(page);
  const before = await rows(page).count();
  await page.getByRole('button', { name: /^Quitar Sentadilla/ }).click();
  await expect(rows(page)).toHaveCount(before - 1);
  await page.getByRole('button', { name: 'Deshacer' }).click();
  await expect(rows(page)).toHaveCount(before);
  await page.getByLabel('Nombre de la rutina').fill('Cambiada');
  await goTo(page, 'Cobros');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.getByLabel('Nombre de la rutina')).toHaveValue('Cambiada');
  await goTo(page, 'Cobros');
  await dialog.getByRole('button', { name: /sin guardar/i }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Cobros' })).toBeVisible();
});

test('ordena ejercicios arrastrando y con el teclado', async ({ page }) => {
  await openRoutine(page);
  const handles = page.getByTitle('Arrastrar para ordenar');
  const target = await handles.nth(2).boundingBox();
  if (!target) throw new Error('No se ve la tercera fila');
  await handles
    .nth(0)
    .dragTo(handles.nth(2), { targetPosition: { x: target.width / 2, y: target.height - 4 } });
  await expect(rows(page).first()).toHaveAccessibleName(/Peso muerto/);
  await expect(rows(page).nth(2)).toHaveAccessibleName(/Sentadilla/);
  const up = page.getByRole('button', { name: /^Subir Sentadilla/ });
  while (await up.isEnabled()) {
    await up.focus();
    await page.keyboard.press('Enter');
  }
  await expect(rows(page).first()).toHaveAccessibleName(/Sentadilla/);
});

test('asigna una plantilla y abre la ficha', async ({ page }) => {
  await open(page, 'Rutinas');
  await page.getByRole('button', { name: 'Asignar' }).first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('dialog').getByText('Marco Inventado Solís').click();
  await expect(page.getByText(/Marco Inventado Solís/).first()).toBeVisible();
});

test('edita la dieta de un cliente y publica', async ({ page }) => {
  await openClient(page);
  await page.getByRole('button', { name: 'Editar Semana laboral' }).click();
  await page.getByLabel('Nombre de la dieta').fill('Semana nueva');
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await page.getByRole('button', { name: /Volver a la ficha/ }).click();
  await expect(page.getByRole('heading', { name: 'Espacio del cliente' })).toBeFocused();
  await expect(page.getByText('Semana nueva', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Publicar cambios' }).click();
  await expect(page.getByText('Publicado hace un momento')).toBeVisible();
});

test('pide el nombre del coach antes de publicar', async ({ page }) => {
  await openClient(page, 'sin-nombre');
  await page.getByRole('button', { name: 'Publicar cambios' }).click();
  await page.getByRole('dialog').getByRole('textbox').fill('Coach de Prueba');
  await page.getByRole('button', { name: 'Guardar y publicar' }).click();
  await expect(page.getByText('Publicado hace un momento')).toBeVisible();
});

test('avisa que la invitación no subió y no la vuelve a mostrar', async ({ page }) => {
  await openClient(page, 'sin-internet');
  await page.getByRole('button', { name: 'Invitar otro dispositivo' }).click();
  await expect(page.getByText('El código todavía no sirve')).toBeVisible();
  const code = await page.getByLabel(/^Código/).inputValue();
  await page.getByRole('button', { name: 'Listo, ya lo copié' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  expect(await page.content()).not.toContain(code);
});

test('revoca a quien pidió borrar sus datos', async ({ page }) => {
  await openClient(page, 'pide-borrado');
  await expect(page.getByText(/pidió que borrés sus datos/)).toBeVisible();
  await page.getByRole('button', { name: 'Revocar acceso' }).first().click();
  await page.getByRole('button', { name: 'Revocar y borrar lo publicado' }).click();
  await expect(page.getByText('Acceso revocado', { exact: true })).toBeVisible();
  await expect(page.getByRole('switch')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Volver a invitar' })).toBeVisible();
});

test('retira un acceso sin dueño y confirma un cambio de servidor', async ({ page }) => {
  await open(page, 'Inicio', 'sin-dueno');
  await page.getByRole('button', { name: 'Revisar' }).click();
  await page.getByRole('button', { name: 'Retirar el acceso de Rosa Inventada Mora' }).click();
  await page.getByRole('button', { name: 'Retirar y borrar lo publicado' }).click();
  await expect(page.getByText(/^Pediste retirar el acceso de Rosa/)).toBeVisible();
  await expect(page.getByText('Todavía no ingresó')).toBeVisible();
  await open(page, 'Planes', 'cambio-servidor');
  await page.getByRole('button', { name: 'Usar la conexión nueva' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Usar la conexión nueva' }).click();
  await expect(page.getByText('La sincronización está en pausa')).toBeHidden();
});

test('sin internet, revocar y dejar de compartir quedan pendientes', async ({ page }) => {
  await openClient(page, 'sin-internet');
  await page.getByRole('switch').click();
  await expect(page.getByText(/mientras tanto los sigue viendo/)).toBeVisible();
  await page.getByRole('button', { name: 'Revocar acceso' }).click();
  await page.getByRole('button', { name: 'Revocar y borrar lo publicado' }).click();
  await expect(page.getByText('Retiro pendiente', { exact: true })).toBeVisible();
  await expect(page.getByText(/^Se retira cuando haya internet/)).toBeVisible();
  await expect(page.getByText('Acceso revocado')).toBeHidden();
});

test('el pedido de borrado se ve en Inicio y en Actividad', async ({ page }) => {
  await open(page, 'Inicio', 'pide-borrado');
  await expect(page.getByText(/plazo de 5 días hábiles/)).toBeVisible();
  await goTo(page, 'Actividad');
  await expect(page.getByText(/plazo de 5 días hábiles/)).toBeVisible();
  await page.getByRole('button', { name: 'Ver ficha de Gabriela Ficticia Núñez' }).first().click();
  await expect(page.getByRole('button', { name: 'Revocar acceso' }).first()).toBeVisible();
});

test('un ex cliente con acceso se puede revocar pero no publicar', async ({ page }) => {
  await openClient(page, 'ex-cliente');
  await expect(page.getByText(/ya no es cliente, pero todavía puede entrar/)).toBeVisible();
  await expect(page.getByRole('button', { name: /^(Publicar|Invitar)/ })).toBeHidden();
  await page.getByRole('button', { name: 'Revocar acceso' }).first().click();
  await page.getByRole('button', { name: 'Revocar y borrar lo publicado' }).click();
  await expect(page.getByText('Acceso revocado', { exact: true })).toBeVisible();
});

test('se puede publicar el retiro de lo último asignado', async ({ page }) => {
  await openClient(page);
  const remove = page.getByRole('button', { name: /^Quitar / });
  while ((await remove.count()) > 0) {
    const before = await remove.count();
    await remove.first().click();
    await page.getByRole('dialog').getByRole('button', { name: 'Quitar', exact: true }).click();
    await expect(remove).toHaveCount(before - 1);
  }
  await page.getByRole('button', { name: 'Publicar cambios' }).click();
  await expect(page.getByText('Publicado hace un momento')).toBeVisible();
});

test('publicar sin haber invitado dice que falta invitar', async ({ page }) => {
  await openClient(page, 'normal', 'Marco Inventado Solís');
  await page.getByRole('button', { name: 'Usar plantilla' }).first().click();
  await page.getByRole('dialog').getByText('Torso y pierna').click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.getByRole('button', { name: 'Publicar', exact: true }).click();
  await expect(page.getByText(/^Quedó listo\. Falta invitar/)).toBeVisible();
});

test('pega tabuladores como espacios y marca los caracteres que no van', async ({ page }) => {
  await openRoutine(page);
  const load = page.getByLabel(/^Carga de /).first();
  await load.fill('40\tkg');
  await expect(load).toHaveValue('40 kg');
  await load.fill('40\u0007kg');
  await page.keyboard.press('Control+s');
  await expect(page.getByText('Carga: tiene caracteres que no se permiten.')).toBeVisible();
  await expect(load).toBeFocused();
  await load.fill('');
  const name = page.getByLabel('Nombre de la rutina');
  await name.fill('💪'.repeat(80));
  await name.press('End');
  await name.pressSequentially('x');
  await expect(name).toHaveValue('💪'.repeat(80));
  await page.keyboard.press('Control+s');
  await expect(page.getByText('Guardado', { exact: true })).toBeVisible();
});

test('pregunta por los datos del contacto antes de abrir una rutina', async ({ page }) => {
  await openClient(page);
  await page.getByRole('button', { name: 'Editar datos' }).click();
  await page.getByLabel('Nombre del contacto').fill('Otro nombre');
  await page.getByRole('button', { name: 'Crear rutina' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Seguir editando' }).click();
  await expect(page.getByLabel('Nombre del contacto')).toHaveValue('Otro nombre');
  await page.getByRole('button', { name: 'Crear rutina' }).click();
  await dialog.getByRole('button', { name: /sin guardar/i }).click();
  await expect(page.getByLabel('Nombre de la rutina')).toBeVisible();
});

test('marca un pedido de plan como atendido', async ({ page }) => {
  await open(page, 'Actividad');
  await page.getByRole('button', { name: 'Marcar como atendido' }).click();
  await expect(page.getByRole('button', { name: 'Marcar como atendido' })).toBeHidden();
});

test('con el acceso apagado solo quedan las plantillas y el cuerpo', async ({ page }) => {
  await openClient(page, 'apagado');
  await expect(page.getByRole('heading', { name: 'Espacio del cliente' })).toBeHidden();
  const navigation = page.getByRole('navigation', { name: 'Secciones' });
  await expect(navigation.getByRole('button', { name: 'Actividad' })).toBeHidden();
  for (const section of ['Rutinas', 'Dietas', 'Cuerpo']) {
    await goTo(page, section);
    await expect(page.getByRole('heading', { level: 1, name: section })).toBeVisible();
  }
  await goTo(page, 'Rutinas');
  await expect(page.getByRole('button', { name: 'Editar' }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Asignar' })).toBeHidden();
});

test('agrega un ejercicio desde el cuerpo solo con el teclado', async ({ page }) => {
  await open(page, 'Cuerpo');
  await page
    .getByRole('button', { name: /^Dorsal ancho/ })
    .first()
    .focus();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: /^Dominada/ }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Agregar a una rutina' }).focus();
  await page.keyboard.press('Enter');
  const day = page.getByLabel('Día', { exact: true });
  await expect(day).toBeVisible();
  await day.selectOption({ label: 'Empuje' });
  await page.getByLabel('Series').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Agregaste Dominada a «Torso y pierna», Empuje.')).toBeVisible();
});

test('el cuerpo lleva del músculo a la animación del ejercicio', async ({ page }) => {
  await open(page, 'Cuerpo');
  await page.getByRole('button', { name: /^Cuádriceps/ }).click();
  const panel = page.getByRole('complementary', { name: 'Ejercicios' });
  await expect(panel.getByRole('heading', { name: 'Cuádriceps' })).toBeVisible();
  await panel.getByLabel('Equipo').selectOption({ label: 'Mancuernas' });
  await expect(panel.getByRole('button', { name: /^Sentadilla con barra/ })).toBeHidden();
  await panel.getByLabel('Equipo').selectOption({ index: 0 });
  await panel.getByRole('button', { name: /^Sentadilla con barra/ }).click();
  await expect(panel.getByRole('heading', { name: 'Errores comunes' })).toBeVisible();
  await expect(page.getByLabel('Avance del movimiento')).toBeVisible();
  await panel.getByRole('button', { name: 'Cuádriceps' }).first().click();
  await panel.getByRole('button', { name: 'Cerrar y ver todo el cuerpo' }).click();
  await expect(panel).toBeHidden();
  await page.getByRole('button', { name: 'Ocultar la lista de músculos' }).click();
  await expect(page.getByRole('navigation', { name: 'Músculos' })).toBeHidden();
});

test('el constructor de rutinas muestra cómo se hace un ejercicio', async ({ page }) => {
  await page.route(/body-assets\/manifest\.json/, async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replaceAll('dominada', 'sin-animacion');
    await route.fulfill({ response, body });
  });
  await open(page, 'Rutinas');
  await page.getByRole('button', { name: 'Editar' }).first().click();
  await page.getByRole('button', { name: 'Ver cómo se hace Sentadilla con barra' }).click();
  const dialog = page.getByRole('dialog', { name: 'Sentadilla con barra' });
  await expect(dialog.getByLabel('Avance del movimiento')).toBeVisible();
  await dialog.getByRole('button', { name: 'Cerrar' }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: 'Ver cómo se hace Dominada' }).click();
  const withoutAnimation = page.getByRole('dialog', { name: 'Dominada' });
  await expect(withoutAnimation.getByText('Todavía no tiene animación.')).toBeVisible();
  await expect(withoutAnimation.getByRole('heading', { name: 'Cómo se hace' })).toBeVisible();
  await expect(withoutAnimation.locator('canvas')).toHaveCount(0);
});

test('las listas vacías explican el primer paso', async ({ page }) => {
  await open(page, 'Rutinas', 'vacio');
  await expect(page.getByText('Todavía no hay rutinas')).toBeVisible();
  await goTo(page, 'Cuerpo');
  await page.getByRole('button', { name: 'Todos los ejercicios' }).click();
  await page.getByRole('button', { name: /^Dominada/ }).click();
  await page.getByRole('button', { name: 'Agregar a una rutina' }).click();
  await expect(page.getByLabel('Nombre de la rutina')).toBeVisible();
});

test('un rechazo del servidor se ve sin bloquear el trabajo', async ({ page }) => {
  await open(page, 'Rutinas', 'error');
  await expect(page.getByText('No se pudo sincronizar')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Crear rutina' }).first()).toBeEnabled();
});

for (const [label, size] of [
  ['1000x640 con zoom de 150 %', { width: 667, height: 427 }],
  ['1000x640', { width: 1000, height: 640 }],
] as const) {
  test(`nada se sale de la pantalla a ${label}`, async ({ page }) => {
    await page.setViewportSize(size);
    const overflow = () =>
      page.evaluate(() => {
        const limit = document.documentElement.clientWidth + 1;
        return [...document.querySelectorAll('main *')]
          .filter(
            (element) =>
              element.closest('table') === null && element.getBoundingClientRect().right > limit,
          )
          .map((element) => `${element.tagName}.${element.className}`)
          .slice(0, 5);
      });
    await openClient(page, 'normal', 'N'.repeat(80));
    await expect(page.getByRole('heading', { name: 'Entrenamientos' })).toBeVisible();
    expect(await overflow()).toEqual([]);
    await openClient(page, 'ex-cliente');
    await expect(page.getByRole('heading', { name: 'Entrenamientos' })).toBeVisible();
    expect(await overflow()).toEqual([]);
    const set = page.getByText(/^8 rep/).first();
    expect((await set.boundingBox())?.height).toBeLessThan(30);
    for (const section of ['Cuerpo', 'Actividad', 'Rutinas']) {
      await open(page, section, 'pide-borrado');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      expect(await overflow()).toEqual([]);
    }
  });
}

for (const width of [1000, 1366, 1920]) {
  test(`no hay desborde horizontal a ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    const overflow = () =>
      page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
    for (const section of ['Rutinas', 'Dietas', 'Cuerpo', 'Actividad']) {
      await open(page, section);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      expect(await overflow()).toBe(0);
    }
    await openClient(page);
    await expect(page.getByRole('heading', { name: 'Entrenamientos' })).toBeVisible();
    expect(await overflow()).toBe(0);
    await openRoutine(page);
    expect(await overflow()).toBe(0);
  });
}
