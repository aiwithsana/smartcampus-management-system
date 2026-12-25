import QRCode from 'qrcode';

export async function generateOfflineQrSvg(text: string): Promise<string> {
  const clean = text.trim();
  if (!clean) return '';
  return QRCode.toString(clean, {
    type: 'svg',
    margin: 1,
    width: 168,
    color: {
      dark: '#0f172a',
      light: '#ffffff',
    },
  });
}
