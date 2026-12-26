// Configuración pública (no es un secreto: el ID de cliente de Google es público por diseño).
// Se rellena al crear el proyecto en Google Cloud (ver README.md).
export const CONFIG = {
  GOOGLE_CLIENT_ID: "470521738881-o2a516sdt7k9sb5386pu1utm188gfv2j.apps.googleusercontent.com",
  SCOPES: [
    "https://www.googleapis.com/auth/calendar",
    "https://www.googleapis.com/auth/drive.readonly",
    "https://www.googleapis.com/auth/drive.file",
  ],
  BODAS_FILE_NAME: "BODAS CONTRATADAS",
  CONTRACTS_FOLDER: "CONTRATOS FIRMADOS",
  TEMPLATES_FOLDER: "12.CONTRATOS",
  CREATIVOS_FOLDER: "02.CREATIVOS BODAS RV",
  INSPIRACION_FOLDER: "Recuerdo Visual - Inspiración",
  INFO_FOLDER: "INFORMACIÓN DE LAS BODAS",
  IDEAS_DOC: "IDEAS CONTENIDO",
  EXTRA_CALENDARS: ["recuerdovisual31@gmail.com"], // calendarios compartidos que la app añade sola
  AUTH_URL: "https://rv-auth.recuerdovisualbodas.workers.dev",
  TIMEZONE: "Europe/Madrid",
  WEDDING_KEYWORD: "boda",
};
