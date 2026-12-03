import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { E2E } from './config';

test('the admin confirms shipping on a new order and the buyer sees the final total', async ({ page, request }) => {
  // Arrange: a buyer's order created straight through the API.
  const created = await request.post(`${E2E.apiUrl}/api/orders`, {
    headers: { 'idempotency-key': randomUUID() },
    data: {
      items: [{ productId: 'aromatica-300', quantity: 1, selectedOptions: { fragrance: 'Café' } }],
      shippingAddress: { fullName: 'Ana Gómez', phone: '3001234567', address: 'Calle 10 # 5-20', city: 'Medellín' },
      guestEmail: 'comprador-admin@example.test',
      privacyAccepted: true,
    },
  });
  expect(created.status()).toBe(201);
  const { order } = await created.json() as { order: { id: string; orderNumber: string; guestToken: string } };

  await test.step('log in', async () => {
    await page.goto('/admin/acceso');
    await page.getByLabel('Correo electrónico').fill(E2E.admin.email);
    await page.getByRole('textbox', { name: /^Contraseña/ }).fill(E2E.admin.password);
    await page.getByRole('button', { name: 'Ingresar de forma segura' }).click();
    await page.getByRole('link', { name: 'Abrir administración' }).click();
    await expect(page.getByText('Administración', { exact: true })).toBeVisible();
  });

  await test.step('the overview counts the pending order', async () => {
    await expect(page.getByText('Pedidos pendientes')).toBeVisible();
    await expect(page.locator('.stat-grid article', { hasText: 'Pedidos pendientes' }).locator('b')).not.toHaveText('0');
  });

  await test.step('products lists the catalog', async () => {
    await page.getByRole('button', { name: 'Productos', exact: true }).click();
    await expect(page.getByText('Vela aromática 300 g').first()).toBeVisible();
  });

  await test.step('confirm shipping on the order', async () => {
    await page.getByRole('button', { name: /^Pedidos/ }).click();
    const block = page.locator('.admin-order-block', { hasText: `#${order.orderNumber}` });
    await expect(block).toContainText('Invitado');
    await expect(block).toContainText('40.000');
    await block.getByLabel('Valor de envío').fill('8000');
    page.once('dialog', (dialog) => void dialog.accept());
    await block.getByRole('button', { name: 'Confirmar envío y total' }).click();
    await expect(block.getByRole('button', { name: 'Actualizar total' })).toBeVisible();
    await expect(block).toContainText('48.000');
  });

  await test.step('the buyer now sees the confirmed total', async () => {
    const guest = await request.get(`${E2E.apiUrl}/api/orders/${order.id}/guest`, { headers: { 'x-order-token': order.guestToken } });
    expect(guest.status()).toBe(200);
    expect((await guest.json()).order).toMatchObject({ shippingConfirmed: true, totalCop: 48_000 });
  });

  await test.step('payment settings can be saved', async () => {
    await page.getByRole('button', { name: 'Pagos', exact: true }).click();
    await page.getByLabel('Llave o número de cuenta').fill('llave-e2e');
    await page.getByLabel('Titular de la cuenta').fill('Celestial E2E');
    await page.getByRole('button', { name: 'Guardar configuración' }).click();
    await expect.poll(async () => {
      const settings = await request.get(`${E2E.apiUrl}/api/payment-settings`);
      return (await settings.json() as { settings: { bankKey: string | null } | null }).settings?.bankKey;
    }).toBe('llave-e2e');
  });
});
