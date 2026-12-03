import type { PaymentSettings } from '@/shared/schemas';
import type { AdminTabProps } from './types';

type Props = AdminTabProps & {
  paymentSettings: PaymentSettings | null;
  uploadImage: (file: File) => Promise<string>;
};

export function PaymentSettingsTab({ paymentSettings, busy, mutate, setMessage, uploadImage }: Props) {
  async function submitPaymentSettings(formData: FormData) {
    try {
      const qrFile = formData.get('qrImage') as File | null;
      const qrImageUrl = qrFile && qrFile.size > 0 ? await uploadImage(qrFile) : paymentSettings?.qrImageUrl ?? undefined;
      await mutate('/api/admin/payment-settings', 'PUT', {
        bankKey: formData.get('bankKey') || null,
        accountHolder: formData.get('accountHolder') || null,
        instructions: formData.get('instructions') || null,
        ...(qrImageUrl ? { qrImageUrl } : {}),
      });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Error');
    }
  }

  return (
    <form className="admin-form inline-form small" onSubmit={(event) => { event.preventDefault(); void submitPaymentSettings(new FormData(event.currentTarget)); }}>
      <h2>Configuración de pago por transferencia</h2>
      <input name="bankKey" placeholder="Llave / número de cuenta" aria-label="Llave o número de cuenta" defaultValue={paymentSettings?.bankKey ?? ''} />
      <input name="accountHolder" placeholder="A nombre de" aria-label="Titular de la cuenta" defaultValue={paymentSettings?.accountHolder ?? ''} />
      <textarea name="instructions" placeholder="Instrucciones para el cliente" aria-label="Instrucciones de transferencia para el cliente" defaultValue={paymentSettings?.instructions ?? ''} />
      <label className="image-field">
        <span>Código QR {paymentSettings?.qrImageUrl ? '(deja vacío para conservar el actual)' : ''}</span>
        {paymentSettings?.qrImageUrl && <img src={paymentSettings.qrImageUrl} alt="" className="image-preview" />}
        <input name="qrImage" type="file" accept="image/jpeg,image/png,image/webp" />
      </label>
      <button disabled={busy}>Guardar configuración</button>
    </form>
  );
}
