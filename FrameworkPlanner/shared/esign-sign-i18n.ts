/**
 * EN/ES strings for the public envelope signer page (/esign/:token,
 * client/src/pages/esign-sign.tsx). The other signer UI
 * (sign-contract.tsx) already had a toggle; this page was English-only
 * even though a Spanish consent text existed server-side (verifier gap,
 * 2026-12-29).
 *
 * The consent text itself is served by the API in both languages
 * (server/esign/types.ts) and the language the signer used is recorded
 * with the signature. Spanish wording needs attorney review before it is
 * marketed as a Spanish signing flow — same caveat as the existing
 * Spanish consent in server/services/esign/core.ts. Not legal advice.
 */
export type EsignLang = "en" | "es";

export function normalizeEsignLang(raw: unknown): EsignLang {
  return String(raw || "").trim().toLowerCase().startsWith("es") ? "es" : "en";
}

export const ESIGN_SIGN_STRINGS = {
  en: {
    languageToggle: "Español",
    loading: "Loading document…",
    linkUnavailable: "Link unavailable",
    linkUnavailableHelp:
      "This signing link is invalid, expired, or has already been used. Contact Ocean Luxe for a new link.",
    failedToLoad: "Failed to load",
    linkNotFound: "Link not found",
    document: "Document",
    steps: { review: "1 · Review", consent: "2 · E-Consent", capture: "3 · Sign", intent: "4 · Confirm", done: "Done" },
    reviewTitle: "Review the document",
    signingAs: "Signing as",
    expires: "expires",
    continue: "Continue",
    declineToSign: "Decline to sign",
    consentTitle: "Electronic consent",
    consentAgree: "I have read and agree to the electronic consent above.",
    back: "Back",
    agreeContinue: "I agree — continue",
    captureTitle: "Capture your signature",
    captureHelp: "Draw, type, or upload — all three are legally equivalent here.",
    draw: "Draw",
    type: "Type",
    upload: "Upload",
    clear: "Clear",
    typeFullName: "Type your full name",
    typePlaceholder: "e.g. Jane A. Doe",
    uploadLabel: "Upload a PNG/JPEG of your signature",
    uploadedAlt: "Uploaded signature",
    uploadTypeError: "Please upload a PNG or JPEG image",
    uploadSizeError: "Image must be under 4 MB",
    intentTitle: "Confirm your intent to sign",
    intentHelp:
      "Type your full legal name exactly. This, together with your captured signature and e-consent, constitutes your binding electronic signature.",
    legalName: "Full legal name",
    legalNamePlaceholder: "Your full legal name",
    signing: "Signing…",
    signDocument: "Sign document",
    captureFirst: "Capture your signature first",
    legalNameRequired: "Type your full legal name to confirm intent",
    signingFailed: "Signing failed",
    documentSigned: "Document signed",
    declinedTitle: "You declined to sign",
    signedTitle: "Signed",
    allComplete:
      "All signers have completed. The signed packet and Certificate of Completion are below.",
    recorded:
      "Your signature has been recorded. You'll be notified when all signers complete.",
    downloadPdf: "Download signed PDF",
    certificate: "CERTIFICATE OF COMPLETION",
    certEnvelope: "Envelope",
    certDocument: "Document",
    certStatus: "Status",
    certCompleted: "Completed",
    certLanguage: "Signing language",
    certSigners: "SIGNERS",
    pending: "pending",
    declineReasonLabel: "Reason (optional)",
    declineReasonPlaceholder: "Why are you declining?",
    cancel: "Cancel",
    confirmDecline: "Confirm decline",
    declineFailed: "Decline failed",
    footer:
      "Every action on this page is logged with a timestamp, IP address, and device information, and sealed into a tamper-evident audit trail.",
  },
  es: {
    languageToggle: "English",
    loading: "Cargando documento…",
    linkUnavailable: "Enlace no disponible",
    linkUnavailableHelp:
      "Este enlace de firma no es válido, ha vencido o ya fue utilizado. Contacte a Ocean Luxe para obtener un enlace nuevo.",
    failedToLoad: "No se pudo cargar",
    linkNotFound: "Enlace no encontrado",
    document: "Documento",
    steps: { review: "1 · Revisar", consent: "2 · Consentimiento electrónico", capture: "3 · Firmar", intent: "4 · Confirmar", done: "Listo" },
    reviewTitle: "Revise el documento",
    signingAs: "Firmando como",
    expires: "vence",
    continue: "Continuar",
    declineToSign: "Rechazar firmar",
    consentTitle: "Consentimiento electrónico",
    consentAgree: "He leído y acepto el consentimiento electrónico anterior.",
    back: "Atrás",
    agreeContinue: "Acepto — continuar",
    captureTitle: "Capture su firma",
    captureHelp: "Dibuje, escriba o suba su firma; las tres opciones son legalmente equivalentes aquí.",
    draw: "Dibujar",
    type: "Escribir",
    upload: "Subir",
    clear: "Borrar",
    typeFullName: "Escriba su nombre completo",
    typePlaceholder: "p. ej., Juana A. Pérez",
    uploadLabel: "Suba una imagen PNG/JPEG de su firma",
    uploadedAlt: "Firma subida",
    uploadTypeError: "Suba una imagen PNG o JPEG",
    uploadSizeError: "La imagen debe pesar menos de 4 MB",
    intentTitle: "Confirme su intención de firmar",
    intentHelp:
      "Escriba su nombre legal completo exactamente. Esto, junto con su firma capturada y su consentimiento electrónico, constituye su firma electrónica vinculante.",
    legalName: "Nombre legal completo",
    legalNamePlaceholder: "Su nombre legal completo",
    signing: "Firmando…",
    signDocument: "Firmar documento",
    captureFirst: "Primero capture su firma",
    legalNameRequired: "Escriba su nombre legal completo para confirmar su intención",
    signingFailed: "No se pudo firmar",
    documentSigned: "Documento firmado",
    declinedTitle: "Usted rechazó firmar",
    signedTitle: "Firmado",
    allComplete:
      "Todos los firmantes han completado. El paquete firmado y el Certificado de Finalización están abajo.",
    recorded:
      "Su firma ha sido registrada. Se le notificará cuando todos los firmantes completen.",
    downloadPdf: "Descargar PDF firmado",
    certificate: "CERTIFICADO DE FINALIZACIÓN",
    certEnvelope: "Sobre",
    certDocument: "Documento",
    certStatus: "Estado",
    certCompleted: "Completado",
    certLanguage: "Idioma de firma",
    certSigners: "FIRMANTES",
    pending: "pendiente",
    declineReasonLabel: "Motivo (opcional)",
    declineReasonPlaceholder: "¿Por qué rechaza firmar?",
    cancel: "Cancelar",
    confirmDecline: "Confirmar rechazo",
    declineFailed: "No se pudo registrar el rechazo",
    footer:
      "Cada acción en esta página se registra con fecha y hora, dirección IP e información del dispositivo, y se sella en un registro de auditoría a prueba de alteraciones.",
  },
} as const;

export type EsignSignStrings = (typeof ESIGN_SIGN_STRINGS)["en"];
