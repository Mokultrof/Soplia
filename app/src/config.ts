// URL del servidor (te la da `npx wrangler deploy`) y la contraseña que pusiste en APP_TOKEN.
// Se configuran en `app/.env` (usa `app/.env.example` como plantilla) para no exponer credenciales en GitHub.
export const SERVIDOR_URL = process.env.EXPO_PUBLIC_SERVIDOR_URL ?? "";
export const APP_TOKEN = process.env.EXPO_PUBLIC_APP_TOKEN ?? "";

// Ajustes de detección automática (los números de diagnóstico en pantalla ayudan a afinarlos)
export const TAMANO_HUELLA = 48; // lado de la miniatura usada para comparar fotos
export const UMBRAL_QUIETO = 0.45; // "quieto" en pantalla debe estar por debajo de esto para considerar la cámara quieta
export const UMBRAL_NUEVA = 0.55; // "cambio" en pantalla por encima de esto = probablemente otra pregunta
export const REPETIR_MS = 4000; // con la cámara quieta, vuelve a preguntar a la IA cada tanto aunque no detecte cambio
export const PAUSA_MS = 250; // espera entre fotos
export const MOSTRAR_DIAGNOSTICO = true; // muestra los números de detección en pantalla
