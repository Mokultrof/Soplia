// "Huella" de una imagen: la reducimos a una miniatura en escala de grises para comparar
// fotos rápidamente en el celular, sin gastar llamadas a la IA.
import jpeg from "jpeg-js";

export function huella(base64Jpeg: string): Float32Array {
  const bin = atob(base64Jpeg);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);

  const { data, width, height } = jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true });
  const n = width * height;
  const gris = new Float32Array(n);
  let suma = 0;
  for (let i = 0; i < n; i++) {
    const v = data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114;
    gris[i] = v;
    suma += v;
  }

  // Normalizamos (media 0, desviación 1): así los cambios de luz o de contraste
  // no cuentan, y una hoja con poco contraste se compara igual que una con mucho.
  const media = suma / n;
  let varianza = 0;
  for (let i = 0; i < n; i++) {
    gris[i] -= media;
    varianza += gris[i] * gris[i];
  }
  const desv = Math.sqrt(varianza / n) || 1;
  for (let i = 0; i < n; i++) gris[i] /= desv;
  return gris;
}

// Diferencia promedio entre dos huellas: 0 = idénticas, ~1.1 = sin relación.
export function diferencia(a: Float32Array | null, b: Float32Array | null): number {
  if (!a || !b || a.length !== b.length) return Infinity;
  let total = 0;
  for (let i = 0; i < a.length; i++) total += Math.abs(a[i] - b[i]);
  return total / a.length;
}
