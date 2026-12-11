/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_PRIVY_APP_ID?: string;
  readonly VITE_MOCK?: string;
  readonly VITE_SOLANA_CLUSTER?: string;
}

declare module 'qrcode/lib/core/qrcode' {
  const QRCode: {
    create(text: string, options?: { errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H' }): {
      modules: { size: number; get(row: number, col: number): number };
    };
  };
  export default QRCode;
}
