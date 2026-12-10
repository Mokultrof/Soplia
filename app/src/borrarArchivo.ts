// Borra un archivo temporal de la cámara.
// En web las fotos son data URLs (no hay sistema de archivos), así que no hay nada que borrar.
import { Platform } from "react-native";

let moduloNativo: Promise<typeof import("expo-file-system")> | null = null;

function cargarModuloNativo() {
  moduloNativo ??= import("expo-file-system");
  return moduloNativo;
}

export async function borrar(uri?: string): Promise<void> {
  if (!uri || Platform.OS === "web") return;
  try {
    const { File } = await cargarModuloNativo();
    new File(uri).delete();
  } catch {
    // si no se pudo borrar, no pasa nada
  }
}
