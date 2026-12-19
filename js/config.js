// Configuración pública (no es un secreto: el ID de cliente de Google es público por diseño).
// Se rellena al crear el proyecto en Google Cloud (ver README.md).
export const CONFIG = {
  GOOGLE_CLIENT_ID: "PEGAR_AQUI_EL_CLIENT_ID.apps.googleusercontent.com",
  SCOPES: [
    "https://www.googleapis.com/auth/calendar",
    "https://www.googleapis.com/auth/drive.readonly",
    "https://www.googleapis.com/auth/drive.file",
  ],
  TIMEZONE: "Europe/Madrid",
  WEDDING_KEYWORD: "boda",
};
