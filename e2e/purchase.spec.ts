import { expect, test } from '@playwright/test';

test('a guest picks a candle, checks out and gets a confirmation that holds the payment back', async ({ page }) => {
  await page.goto('/catalogo');
  await page.getByRole('link', { name: /Vela aromática 300 g/ }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Vela aromática 300 g' })).toBeVisible();

  await page.getByLabel('Aroma').selectOption('Café');
  await page.getByRole('button', { name: 'Añadir a la bolsa' }).click();
  await expect(page.getByRole('button', { name: /Añadido a la bolsa/ })).toBeVisible();

  await page.goto('/carrito');
  await expect(page.getByRole('heading', { name: 'Bolsa de compra' })).toBeVisible();
  await page.getByLabel('Correo electrónico').fill('comprador@example.test');
  await page.getByLabel('Nombre completo').fill('Ana Gómez');
  await page.getByLabel('Teléfono').fill('3001234567');
  await page.getByLabel('Dirección').fill('Calle 10 # 5-20');
  await page.getByLabel('Ciudad').fill('Medellín');
  await page.getByRole('checkbox', { name: /Autorizo/ }).check();
  await page.getByRole('button', { name: 'Confirmar pedido seguro' }).click();

  // The price comes from the database, and the buyer must not pay before shipping is confirmed.
  await expect(page.getByRole('heading', { name: 'Pedido recibido' })).toBeVisible();
  await expect(page.locator('.detail-price')).toContainText('40.000');
  await expect(page.getByText('No realices la transferencia todavía.')).toBeVisible();
  await expect(page.getByRole('link', { name: /Enviar pedido por WhatsApp/ }))
    .toHaveAttribute('href', /^https:\/\/wa\.me\/573001112233\?text=/);
  await expect(page.getByLabel('Adjuntar comprobante de pago')).toHaveCount(0);

  // The confirmation survives a reload in the same tab.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Pedido recibido' })).toBeVisible();
});
