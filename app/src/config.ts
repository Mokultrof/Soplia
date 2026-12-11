// URL del servidor (te la da `npx wrangler deploy`) y la contraseña que pusiste en APP_TOKEN.
// Se configuran en `app/.env` (usa `app/.env.example` como plantilla) para no exponer credenciales en GitHub.
export const SERVIDOR_URL = process.env.EXPO_PUBLIC_SERVIDOR_URL ?? "";
export const APP_TOKEN = process.env.EXPO_PUBLIC_APP_TOKEN ?? "";

// Ajustes de detección automática (los números de diagnóstico en pantalla ayudan a afinarlos)
export const TAMANO_HUELLA = 48; // lado de la miniatura usada para comparar fotos
export const UMBRAL_QUIETO = 0.45; // "quieto" en pantalla debe estar por debajo de esto para considerar la cámara quieta
export const UMBRAL_NUEVA = 0.55; // "cambio" en pantalla por encima de esto = probablemente otra pregunta
export const REPETIR_MS = 4000; // si la última consulta falló o no encontró pregunta, reintenta tras este tiempo
export const MIN_ENTRE_CONSULTAS_MS = 4500; // separación mínima entre consultas automáticas (~13 por minuto, límite de Gemini: 15)
export const PAUSA_MS = 250; // espera entre fotos
export const MOSTRAR_DIAGNOSTICO = true; // muestra los números de detección en pantalla
