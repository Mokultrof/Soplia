// Servidor intermedio (Cloudflare Worker).
// Recibe una foto desde la app, se la pasa a la IA elegida y devuelve solo la respuesta.
// Las claves de las IAs viven aquí, nunca dentro del celular.
//
// PROVEEDOR = "gemini"  -> Google Gemini (tiene plan gratuito, con límites diarios)
// PROVEEDOR = "claude"  -> Anthropic Claude (de pago)
import Anthropic from "@anthropic-ai/sdk";

interface Env {
  APP_TOKEN: string; // secreto: npx wrangler secret put APP_TOKEN
  PROVEEDOR?: "gemini" | "claude";

  GEMINI_API_KEY?: string; // secreto: npx wrangler secret put GEMINI_API_KEY
  GEMINI_API_KEY_2?: string; // respaldo opcional: npx wrangler secret put GEMINI_API_KEY_2
  GEMINI_API_KEY_3?: string; // respaldo opcional: npx wrangler secret put GEMINI_API_KEY_3
  GEMINI_MODEL?: string;
  GEMINI_THINKING?: "MINIMAL" | "LOW" | "MEDIUM" | "HIGH";

  ANTHROPIC_API_KEY?: string; // secreto: npx wrangler secret put ANTHROPIC_API_KEY
  CLAUDE_MODEL?: string;
  CLAUDE_EFFORT?: "low" | "medium" | "high";
}

type Resultado = { numero?: string; pregunta: string; respuesta: string; aviso?: string };

const INSTRUCCIONES = `Recibes una foto tomada con la cámara de un celular apuntando a una hoja o pantalla. La foto puede estar girada 90° o 180°: léela en la orientación correcta.
1. Elige UNA pregunta:
   - Si solo una pregunta se ve completa (enunciado y todas sus alternativas), elige esa.
   - Si varias se ven completas, elige la más cercana al centro de la imagen.
   - Ignora preguntas cortadas a las que les falten alternativas.
2. Lee el enunciado y TODAS sus alternativas con cuidado y resuélvela usando tu conocimiento. No te guíes por el formato (negritas, subrayados o marcas) porque pueden ser marcas del usuario.
3. En "respuesta" devuelve SOLO la etiqueta de la alternativa correcta tal como aparece (por ejemplo "C", "b)" o "3"). Si la pregunta no tiene alternativas, responde en máximo 6 palabras.
4. En "numero" devuelve el número de la pregunta tal como aparece (por ejemplo "4"), o "" si no tiene.
5. En "pregunta" copia las primeras 8 palabras del enunciado.
6. Si no hay ninguna pregunta completa y legible, devuelve "respuesta": "", "numero": "" y "pregunta": "".`;

const ESQUEMA = {
  type: "object",
  properties: {
    numero: { type: "string" },
    pregunta: { type: "string" },
    respuesta: { type: "string" },
  },
  required: ["numero", "pregunta", "respuesta"],
  additionalProperties: false,
};

class ErrorIA extends Error {
  constructor(
    public status: number,
    message: string,
    public retryStatus?: number,
  ) {
    super(message);
  }
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

function leerJSON(texto: string): Resultado {
  const d = JSON.parse(texto);
  return {
    numero: String(d.numero ?? ""),
    pregunta: String(d.pregunta ?? ""),
    respuesta: String(d.respuesta ?? ""),
  };
}

// ---------- Gemini (gratis) ----------
async function intentarGemini(payload: string, modelo: string, apiKey: string): Promise<Resultado> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent?key=${apiKey}`;

  const r = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: payload,
  });

  if (r.status === 429) throw new ErrorIA(429, "Se acabó el límite gratuito de Gemini por ahora", 429);
  if (r.status === 401) {
    console.log("Gemini 401", await r.text());
    // Clave no válida o borrada: se prueba la siguiente clave de respaldo
    throw new ErrorIA(500, "Clave de Gemini no válida o borrada. Actualiza GEMINI_API_KEY", 401);
  }
  if (r.status === 400 || r.status === 403) {
    const detalle = await r.text();
    console.log("Gemini", r.status, detalle);
    throw new ErrorIA(
      500,
      `Gemini rechazó la petición (${r.status}). Revisa la clave o el modelo`,
      r.status === 403 ? 403 : undefined,
    );
  }
  if (!r.ok) throw new ErrorIA(502, `Error de Gemini (${r.status})`);

  const datos: any = await r.json();
  const cand = datos.candidates?.[0];
  const texto: string | undefined = cand?.content?.parts
    ?.filter((p: any) => typeof p.text === "string" && !p.thought)
    .map((p: any) => p.text)
    .join("");
  if (!texto) {
    return { pregunta: "", respuesta: "", aviso: `Gemini no respondió (${cand?.finishReason ?? "sin motivo"})` };
  }
  return leerJSON(texto);
}

async function conGemini(imagen: string, env: Env): Promise<Resultado> {
  const claves = [env.GEMINI_API_KEY, env.GEMINI_API_KEY_2, env.GEMINI_API_KEY_3]
    .map((k) => k?.trim())
    .filter((k): k is string => Boolean(k));
  if (claves.length === 0) throw new ErrorIA(500, "Falta GEMINI_API_KEY en el servidor");

  const modelo = env.GEMINI_MODEL ?? "gemini-3.5-flash-lite";
  const payload = JSON.stringify({
    systemInstruction: { parts: [{ text: INSTRUCCIONES }] },
    contents: [
      {
        role: "user",
        parts: [
          { inlineData: { mimeType: "image/jpeg", data: imagen } },
          { text: "¿Cuál es la respuesta correcta?" },
        ],
      },
    ],
    generationConfig: {
      responseMimeType: "application/json",
      responseJsonSchema: ESQUEMA,
      thinkingConfig: { thinkingLevel: env.GEMINI_THINKING ?? "LOW" },
    },
  });

  for (let i = 0; i < claves.length; i++) {
    try {
      return await intentarGemini(payload, modelo, claves[i]);
    } catch (e) {
      const puedeReintentar = e instanceof ErrorIA && e.retryStatus !== undefined;
      if (!puedeReintentar || i === claves.length - 1) throw e;
      console.log(`Gemini clave #${i + 1} falló (${e.retryStatus}), usando respaldo`);
    }
  }

  throw new ErrorIA(429, "Se acabó el límite gratuito de Gemini por ahora");
}

// ---------- Claude (de pago) ----------
async function conClaude(imagen: string, env: Env): Promise<Resultado> {
  if (!env.ANTHROPIC_API_KEY) throw new ErrorIA(500, "Falta ANTHROPIC_API_KEY en el servidor");
  const model = env.CLAUDE_MODEL ?? "claude-opus-5-5";
  // El reintento automático en otro modelo (fallbacks) solo existe para Opus/Sonnet/Fable.
  const usaFallback = !model.startsWith("claude-haiku");

  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 1, timeout: 25_000 });
  try {
    const msg = await client.beta.messages.create({
      model,
      max_tokens: 8000,
      ...(usaFallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
      output_config: {
        effort: env.CLAUDE_EFFORT ?? "low", // "low" = lo más rápido
        format: { type: "json_schema", schema: ESQUEMA },
      },
      system: INSTRUCCIONES,
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: "image/jpeg", data: imagen } },
            { type: "text", text: "¿Cuál es la respuesta correcta?" },
          ],
        },
      ],
    });

    if (msg.stop_reason === "refusal") return { pregunta: "", respuesta: "", aviso: "La IA no quiso responder" };
    if (msg.stop_reason === "max_tokens") return { pregunta: "", respuesta: "", aviso: "Respuesta cortada" };

    const bloque = msg.content.find((b) => b.type === "text");
    return bloque && bloque.type === "text" ? leerJSON(bloque.text) : { pregunta: "", respuesta: "" };
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) throw new ErrorIA(429, "Límite de uso de Claude alcanzado, espera");
    if (e instanceof Anthropic.AuthenticationError) throw new ErrorIA(500, "Clave de Anthropic inválida");
    if (e instanceof Anthropic.APIError) throw new ErrorIA(502, `Error de Claude (${e.status})`);
    throw e;
  }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    if (req.method !== "POST") return json({ error: "Usa POST" }, 405);
    if (!env.APP_TOKEN || req.headers.get("x-app-token") !== env.APP_TOKEN) {
      return json({ error: "No autorizado" }, 401);
    }

    let body: { imagen?: string };
    try {
      body = await req.json();
    } catch {
      return json({ error: "JSON inválido" }, 400);
    }
    if (!body.imagen || body.imagen.length > 6_000_000) {
      return json({ error: "Falta la imagen o es demasiado grande" }, 400);
    }

    const proveedor = env.PROVEEDOR ?? "gemini";
    const inicio = Date.now();
    try {
      const r = proveedor === "claude" ? await conClaude(body.imagen, env) : await conGemini(body.imagen, env);
      return json({ ...r, proveedor, ms: Date.now() - inicio });
    } catch (e) {
      if (e instanceof ErrorIA) return json({ error: e.message }, e.status);
      console.log("Error", e);
      return json({ error: "Error interno del servidor" }, 500);
    }
  },
};
