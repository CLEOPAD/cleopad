// Imagen de una moneda: se lee en el teléfono (galería o cámara), se recorta al centro en cuadrado, se reduce a ≤ 512 px y se comprime (WebP, o PNG si el
// navegador no sabe WebP). Así pesa unos 20–80 KB aunque la foto original sea de 12 MB, y el servidor solo tiene que validarla.
export const MAX_IMAGE_BYTES = 900_000;
export const MAX_SOURCE_BYTES = 20_000_000;
export const IMAGE_SIDE = 512;

const asData = (b: Blob) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(new Error('No se pudo leer la imagen.')); r.readAsDataURL(b); });

export async function readImage(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Elige un archivo de imagen (foto, captura o logo).');
  if (file.size > MAX_SOURCE_BYTES) throw new Error('La imagen original es demasiado grande (máx. 20 MB).');
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch { throw new Error('No se pudo abrir esa imagen. Prueba con una foto JPG, PNG o WebP.'); }
  const side = Math.min(IMAGE_SIDE, Math.min(bmp.width, bmp.height));
  const crop = Math.min(bmp.width, bmp.height);
  const canvas = document.createElement('canvas');
  canvas.width = side; canvas.height = side;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Tu navegador no pudo procesar la imagen.');
  ctx.drawImage(bmp, (bmp.width - crop) / 2, (bmp.height - crop) / 2, crop, crop, 0, 0, side, side);
  bmp.close?.();
  let blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/webp', 0.86));
  if (blob && blob.type !== 'image/webp') blob = null; // algunos navegadores ignoran 'image/webp' y devuelven PNG: lo tratamos como PNG igual
  blob ??= await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
  if (!blob) throw new Error('No se pudo comprimir la imagen.');
  if (blob.size > MAX_IMAGE_BYTES) throw new Error('La imagen sigue pesando demasiado. Prueba con otra.');
  return asData(blob);
}
