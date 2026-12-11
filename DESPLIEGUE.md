# Despliegue de Soplia

La app es un proyecto **Expo SDK 58**. Desde el mismo código salen dos entregables:

- **Web** publicada en GitHub Pages: <https://mokultrof.github.io/Soplia/>
- **APK de Android** generado con EAS Build

---

## 1. Web en GitHub Pages

### 1.1 Configurar los secretos del repositorio

En GitHub: **Settings → Secrets and variables → Actions → New repository secret**.

Crea estos dos secretos:

| Nombre | Valor |
| --- | --- |
| `EXPO_PUBLIC_SERVIDOR_URL` | La URL de tu Worker, por ejemplo `https://soplia-servidor.tu-subdominio.workers.dev` |
| `EXPO_PUBLIC_APP_TOKEN` | El mismo token que pusiste con `npx wrangler secret put APP_TOKEN` |

> Los valores `EXPO_PUBLIC_*` se incrustan en el JavaScript de la web. Cualquiera que abra la web podrá verlos. Por eso el Worker limita el origen con CORS y conviene añadir un límite de peticiones en Cloudflare.

### 1.2 Activar GitHub Pages

En GitHub: **Settings → Pages → Build and deployment**.

- **Source**: `GitHub Actions`.

No hace falta crear la rama `gh-pages`: el workflow `.github/workflows/deploy-web.yml` publica el contenido de `app/dist`.

### 1.3 Publicar

Cada push a `main` publica la web. También puedes lanzarlo a mano desde **Actions → Publicar web en GitHub Pages → Run workflow**.

URL final: <https://mokultrof.github.io/Soplia/>

### 1.4 Probar la web en local

```bash
cd app
cp .env.example .env    # rellena SERVIDOR_URL y APP_TOKEN
npm install
npm run web
```

`npm run web` abre el servidor de desarrollo. La cámara solo funciona en `localhost` o por HTTPS; no uses la IP local por HTTP.

Para generar la build de producción:

```bash
npm run export:web
```

El resultado queda en `app/dist`. Ten en cuenta que `experiments.baseUrl` está configurado como `/Soplia`, así que la build espera servirse en `https://mokultrof.github.io/Soplia/`. Si cambias el nombre del repositorio o usas un dominio propio, actualiza `app/app.json`, `servidor/wrangler.toml` y este documento.

---

## 2. Worker de Cloudflare

### 2.1 Desplegar los cambios

```bash
cd servidor
npm install
npx wrangler deploy
```

Si aún no has configurado los secretos:

```bash
npx wrangler secret put APP_TOKEN
npx wrangler secret put GEMINI_API_KEY
```

El Worker permite peticiones web solo desde los orígenes de `ORIGENES_PERMITIDOS` en `servidor/wrangler.toml`:

```toml
ORIGENES_PERMITIDOS = "https://mokultrof.github.io,http://localhost:8081,http://localhost:19006"
```

La app nativa no envía `Origin`, así que sigue funcionando sin CORS.

### 2.2 Añadir límite de peticiones (recomendado)

En Cloudflare: **Security → WAF → Rate limiting rules → Create rule**.

- **When incoming requests match**: host del Worker (`soplia-servidor.<tu-subdominio>.workers.dev`) y método `POST`.
- **Rate**: por ejemplo, 30 peticiones por minuto por IP.
- **Action**: Block.

Esto protege la cuota gratuita de Gemini aunque alguien copie el token de la web.

### 2.3 Comprobar CORS

```bash
curl -i -X OPTIONS "https://TU-WORKER.workers.dev" \
  -H "Origin: https://mokultrof.github.io" \
  -H "Access-Control-Request-Method: POST" \
  -H "Access-Control-Request-Headers: content-type,x-app-token"
```

Debe responder `204` con `Access-Control-Allow-Origin: https://mokultrof.github.io`.

---

## 3. APK de Android con EAS

### 3.1 Requisitos

- Una cuenta gratuita en <https://expo.dev>.
- Node 22 LTS recomendado. Expo SDK 58 avisa si usas Node 25; funciona, pero Node 22 evita sorpresas.
- EAS CLI:

```bash
npm install -g eas-cli
# o usa siempre: npx eas-cli@latest
```

### 3.2 Vincular el proyecto

```bash
cd app
npx eas-cli login
npx eas-cli init
```

`eas init` añade `extra.eas.projectId` a `app/app.json`. Es necesario para que EAS sepa a qué proyecto pertenece la build.

### 3.3 Configurar las variables en EAS

Se configuran para el entorno `preview` (APK de prueba) y `production` (Play Store):

```bash
npx eas-cli env:set --name EXPO_PUBLIC_SERVIDOR_URL --value "https://TU-WORKER.workers.dev" --environment preview --visibility plaintext
npx eas-cli env:set --name EXPO_PUBLIC_APP_TOKEN --value "TU_TOKEN" --environment preview --visibility sensitive

npx eas-cli env:set --name EXPO_PUBLIC_SERVIDOR_URL --value "https://TU-WORKER.workers.dev" --environment production --visibility plaintext
npx eas-cli env:set --name EXPO_PUBLIC_APP_TOKEN --value "TU_TOKEN" --environment production --visibility sensitive
```

No subas `app/.env` al repositorio. Ya está en `.gitignore`.

### 3.4 Generar el APK

```bash
npx eas-cli build -p android --profile preview
```

Al terminar, EAS te da un enlace de descarga. Abre ese enlace en el móvil, descarga el `.apk` y permite la instalación desde orígenes desconocidos.

### 3.5 Build para Google Play (opcional)

```bash
npx eas-cli build -p android --profile production
```

Genera un `.aab` firmado. Para subirlo a Play Store necesitas una cuenta de Google Play Developer.

---

## 4. Checklist de prueba

- [ ] La web carga en `https://mokultrof.github.io/Soplia/`.
- [ ] El navegador pide permiso de cámara y se ve la vista de cámara.
- [ ] Al apuntar a una pregunta, aparece la respuesta.
- [ ] El APK se instala en el móvil.
- [ ] El APK pide permiso de cámara y responde igual que la web.
- [ ] El Worker responde con CORS correcto y tiene rate limit.

---

## Notas

- **Cambiar de repositorio**: actualiza `experiments.baseUrl` en `app/app.json` (por ejemplo `/NuevoRepo`), `ORIGENES_PERMITIDOS` en `servidor/wrangler.toml` y la URL de esta guía.
- **Dominio propio**: cambia `baseUrl` a `/` y añade el dominio a `ORIGENES_PERMITIDOS`.
- **iOS**: el proyecto ya tiene `ios.bundleIdentifier`, pero compilar para iPhone requiere una cuenta Apple Developer y firma. El perfil `preview` actual genera APK Android; para iOS habría que añadir un perfil y ejecutar `eas build -p ios`.
- **Token público**: asumido. La protección real es el rate limit de Cloudflare, no el CORS.
