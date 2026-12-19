# Recuerdo Visual · app interna

Web instalable (PWA) para Recuerdo Visual: calendario de Google, bodas, contratos y archivos de Drive, ideas de reels y tareas.

- **Este repositorio no contiene datos.** Todo se lee de Google al iniciar sesión con la cuenta de la empresa.
- El Drive se lee en **solo lectura**. La única escritura es en el calendario y en una hoja propia de la app («Recuerdo Visual - Datos de la app»).
- Sin servidor: GitHub Pages + APIs de Google (gratis).

## Configuración de Google (una vez)
1. Google Cloud: crear proyecto y activar Google Calendar API, Google Drive API y Google Sheets API.
2. Pantalla de consentimiento (externa) y publicarla «En producción».
3. Credenciales → ID de cliente de OAuth → Aplicación web.
   - Orígenes JavaScript: `https://emiliojstar.github.io`
   - URI de redirección: `https://emiliojstar.github.io/recuerdovisual/`
4. Pegar el ID de cliente en `js/config.js`.

## Pruebas
    pip install playwright && playwright install chromium
    python tests/e2e.py
(usa una API de Google simulada)

## Al publicar cambios
Sube `VERSION` en `sw.js`.
