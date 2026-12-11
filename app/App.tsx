import { useEffect, useRef, useState } from "react";
import { Platform, Pressable, StatusBar, StyleSheet, Text, Vibration, View } from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import { ImageManipulator, SaveFormat, type ImageManipulatorContext } from "expo-image-manipulator";
import { useKeepAwake } from "expo-keep-awake";
import { borrar } from "./src/borrarArchivo";
import { diferencia, huella } from "./src/huella";
import {
  APP_TOKEN,
  MIN_ENTRE_CONSULTAS_MS,
  MOSTRAR_DIAGNOSTICO,
  PAUSA_MS,
  REPETIR_MS,
  SERVIDOR_URL,
  TAMANO_HUELLA,
  UMBRAL_NUEVA,
  UMBRAL_QUIETO,
} from "./src/config";

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fmt = (n: number) => (Number.isFinite(n) ? n.toFixed(2) : "—");
const mensaje = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 140);

// Aplica las transformaciones pendientes y devuelve la imagen en base64 (JPEG).
async function guardar(ctx: ImageManipulatorContext, calidad: number) {
  const img = await ctx.renderAsync();
  try {
    const r = await img.saveAsync({ format: SaveFormat.JPEG, compress: calidad, base64: true });
    void borrar(r.uri);
    return r.base64 ?? "";
  } finally {
    // En web cada imagen es un canvas + un blob URL; liberarlos evita que la memoria crezca.
    if (Platform.OS === "web") {
      img.release();
      ctx.release();
    }
  }
}

// Miniatura cuadrada para comparar fotos: siempre mide lo mismo.
function miniatura(uri: string, lado: number) {
  const ctx = ImageManipulator.manipulate(uri);
  ctx.resize({ width: lado, height: lado });
  return guardar(ctx, 0.8);
}

// Foto para la IA: limita el ancho manteniendo la proporción.
// El límite se aplica al decodificar en vez de con resize(), porque en web
// `resize({ height: null })` se interpreta como 0 y rompe el canvas.
function fotoParaIA(uri: string, ancho: number) {
  return guardar(ImageManipulator.manipulate(uri, { maxWidth: ancho }), 0.7);
}

type Resultado = { numero?: string; pregunta?: string; respuesta?: string; ms?: number; error?: string; aviso?: string };

async function preguntarALaIA(imagen: string): Promise<Resultado> {
  if (!SERVIDOR_URL || !APP_TOKEN) {
    return {
      error:
        Platform.OS === "web"
          ? "Falta configurar el servidor (secrets del repositorio)"
          : "Falta configurar app/.env (SERVIDOR_URL y APP_TOKEN)",
    };
  }
  const control = new AbortController();
  const t = setTimeout(() => control.abort(), 30_000);
  try {
    const r = await fetch(SERVIDOR_URL, {
      method: "POST",
      headers: { "content-type": "application/json", "x-app-token": APP_TOKEN },
      body: JSON.stringify({ imagen }),
      signal: control.signal,
    });
    const texto = await r.text();
    try {
      return JSON.parse(texto) as Resultado;
    } catch {
      return { error: `Respuesta rara del servidor (${r.status})` };
    }
  } catch (e) {
    return { error: `Sin conexión con el servidor: ${mensaje(e)}` };
  } finally {
    clearTimeout(t);
  }
}

export default function App() {
  useKeepAwake(); // que la pantalla no se apague
  const [permiso, pedirPermiso] = useCameraPermissions();
  const camara = useRef<CameraView>(null);
  const [lista, setLista] = useState(false);
  const [activo, setActivo] = useState(true);
  const [respuesta, setRespuesta] = useState("");
  const [cual, setCual] = useState(""); // qué pregunta se respondió
  const [estado, setEstado] = useState("Apunta a una pregunta");
  const [tiempo, setTiempo] = useState<number | null>(null);
  const [diag, setDiag] = useState("");

  const ultimaEnviada = useRef<Float32Array | null>(null);
  const ultimoEnvio = useRef(0);
  const ultimaClave = useRef("");
  const forzar = useRef(false);
  const ultimoOk = useRef(false); // la última consulta obtuvo respuesta para lo que se está viendo
  const consultas = useRef(0); // consultas hechas en esta sesión

  useEffect(() => {
    if (!lista || !activo) return;
    let vivo = true;
    let anterior: Float32Array | null = null;

    (async () => {
      while (vivo) {
        let fotoUri: string | undefined;
        try {
          let foto;
          try {
            foto = await camara.current?.takePictureAsync({
              quality: 0.6,
              shutterSound: false,
              // En web la captura sale como data URL; pedir JPEG y reducirla ahorra memoria.
              ...(Platform.OS === "web" ? { imageType: "jpg" as const, scale: 0.5 } : {}),
            });
          } catch (e) {
            throw new Error(`cámara: ${mensaje(e)}`);
          }
          fotoUri = foto?.uri;
          if (!fotoUri || !vivo) {
            await dormir(500);
            continue;
          }

          const h = huella(await miniatura(fotoUri, TAMANO_HUELLA));
          const dQuieto = diferencia(h, anterior);
          const dCambio = diferencia(h, ultimaEnviada.current);
          anterior = h;

          const desdeUltimo = Date.now() - ultimoEnvio.current;
          const quieta = dQuieto < UMBRAL_QUIETO;
          const nueva = dCambio > UMBRAL_NUEVA;
          // Solo se repite solo si la consulta anterior falló o no encontró pregunta.
          const reintentar = !ultimoOk.current && desdeUltimo > REPETIR_MS;
          // Nunca más rápido que el límite por minuto de Gemini (tocar la pantalla lo salta).
          const permitido = desdeUltimo > MIN_ENTRE_CONSULTAS_MS;
          if (MOSTRAR_DIAGNOSTICO) {
            setDiag(`quieto ${fmt(dQuieto)} · cambio ${fmt(dCambio)} · consultas ${consultas.current}`);
          }

          if (forzar.current || (quieta && permitido && (nueva || reintentar))) {
            forzar.current = false;
            ultimaEnviada.current = h;
            ultimoEnvio.current = Date.now();
            consultas.current += 1;
            setEstado("Analizando…");
            const inicio = Date.now();
            const r = await preguntarALaIA(await fotoParaIA(fotoUri, 1280));
            if (!vivo) break;
            ultimoEnvio.current = Date.now();
            ultimoOk.current = !r.error && !!r.respuesta;

            if (r.error) {
              setEstado(r.error);
            } else if (!r.respuesta) {
              setEstado(r.aviso ?? "No veo ninguna pregunta");
            } else {
              setTiempo(Date.now() - inicio);
              const clave = `${r.pregunta}|${r.respuesta}`;
              if (clave !== ultimaClave.current) {
                ultimaClave.current = clave;
                setRespuesta(r.respuesta);
                setCual([r.numero ? `Pregunta ${r.numero}` : "", r.pregunta ?? ""].filter(Boolean).join(" · "));
                Vibration.vibrate(60);
                setEstado("Nueva respuesta");
              } else {
                setEstado("Misma pregunta");
              }
            }
          } else if (!quieta) {
            setEstado((s) => (s === "Analizando…" ? s : "Mantén la cámara quieta…"));
          }
        } catch (e) {
          setEstado(`Error: ${mensaje(e)}`);
          await dormir(1000);
        } finally {
          await borrar(fotoUri);
        }
        await dormir(PAUSA_MS);
      }
    })();

    return () => {
      vivo = false;
    };
  }, [lista, activo]);

  if (!permiso) return <View style={estilos.fondo} />;

  if (!permiso.granted) {
    return (
      <View style={[estilos.fondo, estilos.centro]}>
        <Text style={estilos.texto}>Soplia necesita la cámara para leer las preguntas.</Text>
        <Pressable style={estilos.boton} onPress={pedirPermiso}>
          <Text style={estilos.botonTexto}>Dar permiso</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={estilos.fondo}>
      <StatusBar hidden />
      <CameraView
        ref={camara}
        style={StyleSheet.absoluteFill}
        facing="back"
        autofocus="on"
        animateShutter={false}
        onCameraReady={() => setLista(true)}
      />

      {/* Tocar la pantalla fuerza un análisis inmediato */}
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={() => {
          forzar.current = true;
          setEstado("Analizando…");
        }}
      />

      <View style={estilos.panel}>
        {respuesta ? (
          <Text style={estilos.respuesta} numberOfLines={2} adjustsFontSizeToFit>
            {respuesta}
          </Text>
        ) : (
          <Text style={estilos.ayuda}>Apunta a una pregunta o toca la pantalla</Text>
        )}
        {respuesta && cual ? (
          <Text style={estilos.cual} numberOfLines={1}>
            {cual}
          </Text>
        ) : null}
        <Text style={estilos.estado}>
          {activo ? estado : "En pausa"}
          {tiempo != null && activo ? `  ·  ${(tiempo / 1000).toFixed(1)} s` : ""}
        </Text>
        {MOSTRAR_DIAGNOSTICO && activo && diag ? <Text style={estilos.diag}>{diag}</Text> : null}
        <Pressable style={estilos.boton} onPress={() => setActivo((a) => !a)}>
          <Text style={estilos.botonTexto}>{activo ? "Pausar" : "Reanudar"}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const estilos = StyleSheet.create({
  fondo: { flex: 1, backgroundColor: "#000" },
  centro: { alignItems: "center", justifyContent: "center", padding: 24, gap: 16 },
  texto: { color: "#fff", fontSize: 18, textAlign: "center" },
  panel: {
    position: "absolute",
    left: 16,
    right: 16,
    bottom: 32,
    padding: 16,
    borderRadius: 20,
    backgroundColor: "rgba(0,0,0,0.75)",
    alignItems: "center",
    gap: 8,
  },
  respuesta: { color: "#4ade80", fontSize: 96, fontWeight: "800", textAlign: "center" },
  ayuda: { color: "#fff", fontSize: 18, textAlign: "center", paddingVertical: 12 },
  cual: { color: "#fff", fontSize: 15, fontWeight: "600", textAlign: "center" },
  estado: { color: "#d4d4d4", fontSize: 14, textAlign: "center" },
  diag: { color: "#a3a3a3", fontSize: 12, fontFamily: "monospace" },
  boton: { backgroundColor: "#fff", paddingVertical: 10, paddingHorizontal: 24, borderRadius: 999 },
  botonTexto: { color: "#000", fontWeight: "700", fontSize: 16 },
});
