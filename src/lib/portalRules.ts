// Portal de familias: reglas puras que comparten el navegador (modo mock) y
// el servidor (server/api/portal/*). Sin imports: el servidor lo importa con
// ruta relativa. Las fechas y horas son las del centro (Tucumán), así el
// servidor, que corre en UTC, calcula igual que el navegador.

import type { StaffApptRequest } from "./apptRequestRules";
import type { StaffPracticeInboxItem } from "./practiceRules";

export const CENTER_TZ = "America/Argentina/Tucuman";

// "Vamos a ir" se habilita desde N días antes del turno.
export const CONFIRM_WINDOW_DAYS = 3;
// Un aviso de "no vamos a poder ir" es "a tiempo" si llega con al menos este
// número de días de anticipación (el día anterior al turno o antes).
export const NOTICE_MIN_DAYS = 1;

export const PRIVACY_VERSION = "2026-10-v2";
export const REASON_TEXT_MAX = 140;
export const REASON_CODES = ["salud", "escuela", "transporte", "trabajo", "otro"] as const;
export type ReasonCode = (typeof REASON_CODES)[number];
export type ResponseKind = "confirmo" | "no_puedo";
export type Outcome = "cancelado" | "justificado" | "reprogramado" | "otro";

// Lo que la familia ve de un turno (nunca más que esto)
export type ApptDTO = {
  id: string;
  child_id: string;
  child_first_name: string;
  is_self: boolean; // el turno es del propio titular de la cuenta (paciente adulto)
  date: string; // AAAA-MM-DD (hora del centro)
  time: string; // HH:MM
  duration_minutes: number;
  modality: "presencial" | "telemedicina";
  professional_name: string | null;
  state: "agendado" | "cancelado";
  response: {
    kind: ResponseKind;
    reason_code?: ReasonCode; // solo si la respuesta es de esta cuenta
    at: string; // ISO
    by_me: boolean;
    on_time: boolean; // solo tiene sentido para "no_puedo"
  } | null;
  outcome: Outcome | null; // qué hizo el centro con el aviso
  can_confirm: boolean;
  confirm_from: string | null; // AAAA-MM-DD desde cuándo se puede confirmar
  can_decline: boolean;
  is_today: boolean;
  is_past: boolean;
};

// ── Fechas en la hora del centro ────────────────────────────────────────────

const PARTS = new Intl.DateTimeFormat("en-CA", {
  timeZone: CENTER_TZ, year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

export function centerNow(d: Date = new Date()): { date: string; time: string } {
  const p = Object.fromEntries(PARTS.formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

export function centerDateOf(iso: string): string {
  return centerNow(new Date(iso)).date;
}

export function addDaysKey(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function ageOn(birth: string, today: string): number {
  const [by, bm, bd] = birth.split("-").map(Number);
  const [ty, tm, td] = today.split("-").map(Number);
  let age = ty - by;
  if (tm < bm || (tm === bm && td < bd)) age--;
  return age;
}

// Edad desde la que el paciente puede usar el portal por su cuenta (titular)
export const SELF_ACCESS_AGE = 18;

export function confirmFrom(date: string): string {
  return addDaysKey(date, -CONFIRM_WINDOW_DAYS);
}

export function isNoticeOnTime(noticeIso: string, apptDate: string): boolean {
  return centerDateOf(noticeIso) <= addDaysKey(apptDate, -NOTICE_MIN_DAYS);
}

// ── Validaciones ────────────────────────────────────────────────────────────

export function normalizeDni(raw: string): string {
  return String(raw ?? "").replace(/\D/g, "").slice(0, 10);
}

export function isValidDni(dni: string): boolean {
  return /^\d{6,10}$/.test(dni);
}

// Teléfono argentino como 10 dígitos (característica + número, sin 0 ni 15):
// el mismo número al que apunta WhatsApp (ver whatsappNumber en reminders.ts).
// null si no se puede interpretar.
export function arPhone10(raw: string): string | null {
  let d = raw.replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("54")) {
    d = d.slice(2);
    if (d.startsWith("9")) d = d.slice(1);
  }
  if (d.startsWith("0")) d = d.slice(1);
  if (d.length === 7) d = `381${d}`; // sin característica: San Miguel de Tucumán
  if (d.length === 12) {
    for (const areaLen of [3, 4, 2]) {
      if (d.slice(areaLen, areaLen + 2) === "15") { d = d.slice(0, areaLen) + d.slice(areaLen + 2); break; }
    }
  }
  return d.length === 10 ? d : null;
}

// Mismo teléfono escrito distinto ("3863 15 421234" y "+54 9 3863 421234").
// Un campo puede traer más de un número ("381-4001122 / 381-5556677").
export function samePhone(a: string | null | undefined, b: string | null | undefined): boolean {
  const list = (s: string | null | undefined) => (s ?? "").split(/[/,;|]|\s+[yo]\s+/i).map((x) => x.trim()).filter(Boolean);
  for (const x of list(a)) {
    for (const y of list(b)) {
      const nx = arPhone10(x), ny = arPhone10(y);
      if (nx && ny) { if (nx === ny) return true; continue; }
      // Si alguno no se puede interpretar, alcanza con los últimos 7 dígitos
      const dx = x.replace(/\D/g, ""), dy = y.replace(/\D/g, "");
      if (dx.length >= 7 && dy.length >= 7 && dx.slice(-7) === dy.slice(-7)) return true;
    }
  }
  return false;
}

export function normalizeCode(raw: string): string {
  return String(raw ?? "").replace(/\D/g, "").slice(0, 10);
}

// Cada familia elige la contraseña que quiera: solo el mínimo de Supabase Auth
// (6, no se puede bajar) y el máximo de bcrypt (72). Mismos valores que
// src/lib/passwords.ts para el panel; acá van escritos porque este archivo no
// importa nada. El DNI se recibe por compatibilidad con los llamados.
export function passwordProblem(password: string, repeat: string, _dni: string): string | null {
  if (password.length < 6) return "La contraseña tiene que tener al menos 6 caracteres.";
  if (password.length > 72) return "La contraseña puede tener hasta 72 caracteres.";
  if (password !== repeat) return "Las contraseñas no coinciden.";
  return null;
}

// ── El turno tal como lo ve la familia ──────────────────────────────────────

export type ApptInput = {
  id: string; child_id: string; child_first_name: string; is_self?: boolean;
  date: string; time: string; duration_minutes: number;
  modality: "presencial" | "telemedicina"; professional_name: string | null;
  cancelled: boolean;
  justified?: boolean; // el equipo cargó asistencia "justificado"
};

export type ResponseInput = {
  account_id: string; kind: ResponseKind; reason_code: ReasonCode | null;
  at: string; outcome: Outcome | null;
};

export function computeApptDto(
  a: ApptInput,
  last: ResponseInput | null, // la respuesta más nueva de cualquier adulto
  accountId: string,
  now = centerNow(),
): ApptDTO {
  const isPast = `${a.date} ${a.time}` <= `${now.date} ${now.time}`;
  const byMe = last?.account_id === accountId;
  // Qué hizo el centro con un "no vamos": lo que cargó el equipo, o lo que se
  // deduce del turno (cancelado o falta justificada)
  const outcome: Outcome | null = last?.kind === "no_puedo"
    ? (last.outcome ?? (a.cancelled ? "cancelado" : a.justified ? "justificado" : null))
    : null;
  const resolved = outcome !== null;
  const inWindow = now.date >= confirmFrom(a.date);
  return {
    id: a.id,
    child_id: a.child_id,
    child_first_name: a.child_first_name,
    is_self: !!a.is_self,
    date: a.date,
    time: a.time,
    duration_minutes: a.duration_minutes,
    modality: a.modality,
    professional_name: a.professional_name,
    state: a.cancelled ? "cancelado" : "agendado",
    response: last ? {
      kind: last.kind,
      ...(byMe && last.reason_code ? { reason_code: last.reason_code } : {}),
      at: last.at,
      by_me: byMe,
      on_time: isNoticeOnTime(last.at, a.date),
    } : null,
    outcome,
    can_confirm: !a.cancelled && !isPast && inWindow && !resolved,
    confirm_from: !a.cancelled && !isPast && !inWindow ? confirmFrom(a.date) : null,
    can_decline: !a.cancelled && !isPast && !resolved,
    is_today: a.date === now.date,
    is_past: isPast,
  };
}

// ── Pedidos de copia de la historia clínica ─────────────────────────────────
// La pueden pedir el propio paciente adulto (titular) y su representante
// legal (madre, padre o tutor/a). Un adulto "autorizado" no (Ley 26.529,
// art. 19). La copia se prepara en el centro y se entrega en mano, con DNI:
// el portal solo lleva el pedido y su estado, nunca la historia clínica.

export const HC_REQUEST_KINDS = ["titular", "representante_legal"] as const;
export type HcLinkKind = (typeof HC_REQUEST_KINDS)[number];

export function canRequestHc(linkKind: string): linkKind is HcLinkKind {
  return (HC_REQUEST_KINDS as readonly string[]).includes(linkKind);
}

// enviada: copia digital (etapa E1) que la familia descarga desde el portal
export type HcStatus = "pendiente" | "lista" | "entregada" | "rechazada" | "cancelada" | "enviada";
export const HC_OPEN_STATUSES: readonly HcStatus[] = ["pendiente", "lista"];
export const HC_REJECT_REASONS = ["no_habilitado", "duplicado", "otro"] as const;
export type HcRejectReason = (typeof HC_REJECT_REASONS)[number];
// Pedidos nuevos por cuenta y por día (contra pedidos repetidos por error)
export const HC_DAILY_MAX = 3;
// Hasta cuándo la familia sigue viendo un pedido cerrado (y, si se envió por
// el portal, hasta cuándo puede descargar la copia)
export const HC_VISIBLE_DAYS = 60;
// Para que los pedidos cerrados no se acumulen a la vista: una copia que no
// pudimos preparar se avisa en el inicio (y su tarjeta va en rojo) solo los
// primeros 7 días; de los cerrados de cada persona, solo el más nuevo se ve
// entero, y solo los primeros 30 días. Los demás, hasta HC_VISIBLE_DAYS,
// quedan plegados en "Ver pedidos anteriores".
export const HC_NOTICE_DAYS = 7;
export const HC_RECENT_CLOSED_DAYS = 30;

// ── Copia digital (etapa E1, interruptor "hc_digital") ──────────────────────
// La familia elige cómo recibirla. "portal": el equipo imprime la historia de
// la ficha a PDF, la Dirección la firma digitalmente, el profesional revisa y
// la sube; la familia la descarga (con la contraseña de los últimos 15
// minutos). La entrega en mano sigue estando siempre.
export const HC_CHANNELS = ["mano", "portal"] as const;
export type HcChannel = (typeof HC_CHANNELS)[number];
export const HC_DOC_MAX_BYTES = 10 * 1024 * 1024; // por archivo
export const HC_DOC_MAX_FILES = 5; // por pedido
// Por qué no se ofrece recibirla en el portal (lo ve la familia)
export type HcDigitalBlock = "consent" | "verify" | "not_available";

// Un PDF de la copia, tal como lo ve la familia (para descargarlo)
export type HcDocumentDTO = { id: string; label: string; code: string };

// Lo que la familia ve de un pedido (nunca más que esto)
export type HcRequestDTO = {
  id: string;
  patient_id: string;
  child_first_name: string;
  is_self: boolean; // la copia es de la propia historia clínica del titular
  status: HcStatus;
  created_at: string; // ISO
  ready_at: string | null;
  delivered_at: string | null;
  reject_reason: HcRejectReason | null;
  can_cancel: boolean;
  // Si se puede abrir la página del chico (deja de poder, por ejemplo, con
  // el alta cargada; el pedido se sigue viendo igual)
  child_page: boolean;
  channel: HcChannel; // cómo pidió recibirla
  sent_at: string | null; // enviada por el portal
  available_until: string | null; // hasta cuándo se puede descargar (enviada)
  documents: HcDocumentDTO[]; // solo si está enviada y todavía disponible
  // Cuándo se cerró (entregada, enviada, rechazada o cancelada); null si sigue
  // abierto. Con esto se pliegan los pedidos viejos (splitHcRequests)
  closed_at: string | null;
};

export type HcRow = {
  id: string; patient_id: string; status: HcStatus; created_at: string; updated_at: string;
  ready_at: string | null; delivered_at: string | null; reject_reason: HcRejectReason | null;
  channel?: HcChannel | null; sent_at?: string | null; // sin el script 25: "mano" y null
  // Solo para calcular closed_at (no viajan a la familia)
  rejected_at?: string | null; cancelled_at?: string | null;
};

// Hasta cuándo se puede descargar una copia enviada por el portal
export function hcAvailableUntil(sentAt: string | null): string | null {
  return sentAt ? new Date(Date.parse(sentAt) + HC_VISIBLE_DAYS * 24 * 60 * 60 * 1000).toISOString() : null;
}

// docs: los PDF de una copia enviada (solo se muestran mientras sigue disponible)
export function computeHcDto(
  r: HcRow, child: { display: string; self: boolean; page?: boolean }, docs: HcDocumentDTO[] = [], now: Date = new Date(),
): HcRequestDTO {
  const until = r.status === "enviada" ? hcAvailableUntil(r.sent_at ?? null) : null;
  const available = !!until && Date.parse(until) > now.getTime();
  return {
    id: r.id,
    patient_id: r.patient_id,
    child_first_name: child.display,
    is_self: child.self,
    status: r.status,
    created_at: r.created_at,
    ready_at: r.ready_at,
    delivered_at: r.delivered_at,
    reject_reason: r.status === "rechazada" ? r.reject_reason : null,
    can_cancel: r.status === "pendiente",
    child_page: child.page ?? true,
    channel: r.channel ?? "mano",
    sent_at: r.status === "enviada" ? r.sent_at ?? null : null,
    available_until: until,
    documents: available ? docs : [],
    closed_at: hcClosedAt(r),
  };
}

// Un pedido cerrado se sigue mostrando un tiempo, contado desde que se cerró
export function hcVisible(r: Pick<HcRow, "status" | "created_at" | "updated_at">, now: Date = new Date()): boolean {
  if ((HC_OPEN_STATUSES as readonly string[]).includes(r.status)) return true;
  return now.getTime() - Date.parse(r.updated_at ?? r.created_at) < HC_VISIBLE_DAYS * 24 * 60 * 60 * 1000;
}

// ── Pedidos cerrados: que no se acumulen a la vista ─────────────────────────

const HC_DAY_MS = 24 * 60 * 60 * 1000;

// Cuándo se cerró un pedido: la columna que se guarda junto con el paso que lo
// cerró (delivered_at, sent_at, rejected_at o cancelled_at). updated_at queda
// de respaldo, por si faltara: hoy nada lo cambia después del cierre (las
// notas internas del equipo no lo tocan), pero la columna de cada paso no
// depende de eso. null: sigue abierto (pendiente o lista).
export function hcClosedAt(
  r: Pick<HcRow, "status" | "created_at" | "updated_at" | "delivered_at" | "sent_at" | "rejected_at" | "cancelled_at">,
): string | null {
  if ((HC_OPEN_STATUSES as readonly string[]).includes(r.status)) return null;
  const at = r.status === "entregada" ? r.delivered_at
    : r.status === "enviada" ? r.sent_at
      : r.status === "rechazada" ? r.rejected_at
        : r.cancelled_at;
  return at || r.updated_at || r.created_at;
}

// Desde cuándo está cerrado (por si llegara un pedido sin closed_at, cuenta el pedido)
const closedMs = (r: Pick<HcRequestDTO, "closed_at" | "created_at">) => Date.parse(r.closed_at ?? r.created_at);
const withinDays = (ms: number, days: number, now: Date) => now.getTime() - ms <= days * HC_DAY_MS;

// ¿Sigue abierto para la familia? Pendiente, lista, o enviada por el portal con
// la copia para descargar (los documentos los manda el servidor solo mientras
// sigue disponible: decide su reloj, no el del teléfono, igual que el aviso
// del inicio y los botones de la tarjeta). Una enviada sin descarga (venció,
// o la copia digital está apagada) cuenta como cerrada.
export function hcIsOpen(r: Pick<HcRequestDTO, "status" | "documents">): boolean {
  if (r.status === "pendiente" || r.status === "lista") return true;
  return r.status === "enviada" && r.documents.length > 0;
}

// Rechazada hace 7 días o menos: se avisa en el inicio y la tarjeta va en
// rojo. Después, el mismo texto en gris
export function hcRejectedFresh(r: Pick<HcRequestDTO, "status" | "closed_at" | "created_at">, now: Date = new Date()): boolean {
  return r.status === "rechazada" && withinDays(closedMs(r), HC_NOTICE_DAYS, now);
}

// Inicio: "No pudimos preparar la copia…", a lo sumo uno por persona. Solo si
// el rechazado es el pedido más nuevo de esa persona (si después pidió otra,
// ya no aplica), su página se puede abrir (si no, el pedido entero ya está en
// "Tus pedidos") y se rechazó hace 7 días o menos. Del más nuevo al más viejo
export function hcRejectNotices<T extends HcRequestDTO>(list: T[], now: Date = new Date()): T[] {
  const newest = new Map<string, T>();
  for (const r of list) {
    const cur = newest.get(r.patient_id);
    if (!cur || Date.parse(r.created_at) > Date.parse(cur.created_at)) newest.set(r.patient_id, r);
  }
  return [...newest.values()]
    .filter((r) => r.child_page && hcRejectedFresh(r, now))
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
}

// Los pedidos de una o más personas, para mostrarlos sin que se acumulen.
// current: los que se ven enteros: los abiertos (hcIsOpen, en el orden en que
// llegan) y después, de cada persona, el cerrado más nuevo si se cerró hace
// 30 días o menos. older: los demás cerrados (plegados en "Ver pedidos
// anteriores"). Los cerrados van del que se cerró último al primero.
// keep: ids que ya se mostraron enteros con la página abierta. Siguen enteros
// aunque ahora tocaría plegarlos (por ejemplo, una enviada que dejó de estar
// para descargar al tocar "Descargar"): la tarjeta no salta al plegado y no
// se pierde su mensaje. Ocupan el lugar del cerrado más nuevo de su persona.
export function splitHcRequests<T extends HcRequestDTO>(
  list: T[], now: Date = new Date(), keep: ReadonlySet<string> = new Set(),
): { current: T[]; older: T[] } {
  const open = list.filter((r) => hcIsOpen(r));
  const closed = list.filter((r) => !hcIsOpen(r))
    .sort((a, b) => closedMs(b) - closedMs(a) || Date.parse(b.created_at) - Date.parse(a.created_at));
  const recent: T[] = [];
  const older: T[] = [];
  const seen = new Set<string>();
  for (const r of closed) {
    const first = !seen.has(r.patient_id);
    seen.add(r.patient_id);
    (keep.has(r.id) || (first && withinDays(closedMs(r), HC_RECENT_CLOSED_DAYS, now)) ? recent : older).push(r);
  }
  return { current: [...open, ...recent], older };
}

// Constancia de cada paso de un pedido (solo la ve el equipo)
export type HcEventKind = "pedido" | "lista" | "pendiente" | "entregada" | "rechazada" | "cancelada" | "nota"
  | "documento" | "documento_quitado" | "enviada"; // copia digital (E1)
export type HcEvent = { kind: HcEventKind; by_email: string | null; at: string }; // by_email null: la familia

// ── Bandeja del equipo (panel) ──────────────────────────────────────────────
// Pedidos de copia de la historia clínica y avisos de "no vamos a poder ir".
// Solo la ve el equipo: acá sí van nombres, DNI y el comentario de la familia.

export type StaffHcRequest = {
  id: string;
  patient_id: string;
  patient_name: string; // "Apellido, Nombre"
  patient_dni: string | null;
  link_kind: HcLinkKind;
  requester_name: string;
  requester_dni: string;
  // ¿Quien pidió sigue habilitado hoy? null: ya no tiene cuenta o el pedido está cerrado
  still_allowed: boolean | null;
  status: HcStatus;
  created_at: string;
  ready_at: string | null;
  ready_by_email: string | null;
  delivered_at: string | null;
  delivered_by_email: string | null;
  delivered_to_name: string | null;
  delivered_to_dni: string | null;
  rejected_at: string | null;
  rejected_by_email: string | null;
  reject_reason: HcRejectReason | null;
  cancelled_at: string | null;
  staff_notes: string | null;
  events: HcEvent[]; // del más viejo al más nuevo
  // Copia digital (E1)
  channel: HcChannel;
  sent_at: string | null;
  sent_by_email: string | null;
  documents: StaffHcDocument[]; // los que no se quitaron
  // ¿La cuenta que pidió puede recibirla hoy por el portal? (información de
  // salud activada y vínculo verificado). null: no se puede saber
  digital_ok: boolean | null;
  patient_age: number | null; // de 13 a 17 se suma una casilla al enviarla
};

// Un PDF subido a un pedido de copia (solo lo abren profesionales y Dirección)
export type StaffHcDocument = {
  id: string;
  file_name: string; // nombre original (solo lo ve el equipo)
  size_bytes: number;
  sha256: string;
  code: string; // código de verificación (el mismo que ve la familia)
  uploaded_by_email: string;
  uploaded_at: string;
};

// Al enviar la copia por el portal, el profesional confirma
export type HcSendAcks = {
  complete: boolean; // está completa y es de este paciente
  no_third_parties: boolean; // no tiene datos de otras personas
  signed: boolean; // cada PDF tiene la firma digital de la Dirección
  adolescent?: boolean; // 13 a 17: no incluye lo que contó en confianza
};

export type HcStaffTarget = "pendiente" | "lista" | "entregada" | "rechazada";

// Pasos que el equipo puede dar desde cada estado
// (Enviar por el portal no es un paso de acá: va por su propia acción, con
// los PDF y las confirmaciones)
export const HC_TRANSITIONS: Record<HcStatus, readonly HcStaffTarget[]> = {
  pendiente: ["lista", "entregada", "rechazada"],
  lista: ["entregada", "rechazada", "pendiente"],
  entregada: [],
  rechazada: [],
  cancelada: [],
  enviada: [],
};

// Cómo resuelve el equipo un aviso de "no vamos a poder ir"
//   justificar: asistencia "justificado" en el turno → "Falta justificada"
//   cancelar:   cancela el turno → "Cancelamos el turno por tu aviso"
//   reprogramar: se los contacta para otro día → "Te contactamos para otro día"
//   visto:      solo se toma nota → "Recibimos tu aviso"
export const NOTICE_ACTIONS = ["justificar", "cancelar", "reprogramar", "visto"] as const;
export type NoticeAction = (typeof NOTICE_ACTIONS)[number];

// Turnos confirmados por la familia, según la respuesta más nueva de cada uno.
// rows: de la más nueva a la más vieja
export function confirmedIds(rows: readonly { appointment_id: string; kind: string }[]): Set<string> {
  const newest = new Map<string, string>();
  for (const r of rows) if (!newest.has(r.appointment_id)) newest.set(r.appointment_id, r.kind);
  return new Set([...newest].filter(([, kind]) => kind === "confirmo").map(([id]) => id));
}

// Cómo quedó un aviso: lo que hizo el equipo, o "asistio" si el turno tiene
// asistencia "presente" (avisaron que no venían, pero vinieron)
export type NoticeResolution = Outcome | "asistio";

export type StaffNotice = {
  response_id: string;
  appointment_id: string;
  patient_id: string;
  patient_name: string;
  date: string;
  time: string;
  modality: "presencial" | "telemedicina";
  professional_name: string | null;
  requester_name: string | null; // null si la cuenta ya no existe
  is_self: boolean; // avisó el propio paciente adulto
  reason_code: ReasonCode | null;
  reason_text: string | null;
  at: string;
  on_time: boolean;
  is_past: boolean;
  resolution: NoticeResolution | null; // null: pendiente
  // La familia todavía ve este turno en el portal (si no, hay que avisarle
  // por otro medio: el turno ya pasó, se cargó el alta, etc.)
  family_sees: boolean;
  resolved_at: string | null;
  resolved_by_email: string | null;
};

// turnos: pedidos de turno (src/lib/apptRequestRules.ts)
// practice: chip "Prácticas" (etapa practice, src/lib/practiceRules.ts). Solo
// perfiles clínicos: para Administración llega { allowed: false, items: [] }.
// Sin la etapa prendida no viene.
// ── Contraseña olvidada ─────────────────────────────────────────────────────
// La familia la pide desde «¿Olvidaste tu contraseña?» (queda la fecha en su
// cuenta) y el equipo le da un código nuevo. El código deja entrar a la
// cuenta: por WhatsApp va solo a un teléfono que ya está en su ficha y, en
// mano, solo si se vio el DNI ese día.

export const RECOVERY_DAYS = 3; // vigencia del código

export type StaffRecovery = {
  account_id: string;
  name: string; first_name: string; dni: string;
  requested_at: string | null; // null: no lo pidió por el sitio (o ya se resolvió)
  // Código que todavía sirve, dado después del último pedido
  code_sent: { at: string; by_email: string | null; expires_at: string } | null;
  // Lo que la cuenta ve hoy. Vacío: su acceso no vale (alta, 18 años, DNI cambiado)
  patients: { id: string; name: string; self: boolean }[];
  phones: string[]; // los de su ficha, sin repetir
  // Hay un teléfono que no se ofrece porque también es de otra persona (un
  // adulto responsable del titular, o alguien con un bloqueo judicial)
  shared_phone: boolean;
};

// ¿El pedido sigue abierto? Si después entró con su contraseña, ya la recordó
export function recoveryOpen(requestedAt: string | null, lastLoginAt: string | null): boolean {
  return !!requestedAt && (!lastLoginAt || Date.parse(lastLoginAt) < Date.parse(requestedAt));
}

export type RecoveryCode = {
  created_at: string; expires_at: string; used_at: string | null; revoked_at: string | null; failed_attempts: number;
};

// El código que tiene hoy la familia, si alguno sirve. Si volvió a pedirlo
// después de ese código, no cuenta: hay que darle otro
export function liveRecoveryCode<T extends RecoveryCode>(codes: T[], requestedAt: string | null, maxFails: number, now = Date.now()): T | null {
  return codes
    .filter((c) => !c.used_at && !c.revoked_at && Date.parse(c.expires_at) > now && c.failed_attempts < maxFails
      && (!requestedAt || Date.parse(c.created_at) >= Date.parse(requestedAt)))
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0] ?? null;
}

export type StaffInbox = {
  hc: StaffHcRequest[]; notices: StaffNotice[]; turnos: StaffApptRequest[];
  recoveries?: StaffRecovery[]; // un servidor anterior no la manda
  practice?: { allowed: boolean; items: StaffPracticeInboxItem[] };
};
// practice_pending: filas de "Prácticas" de MIS pacientes (prácticas sin ver y
// metas cumplidas). practice_risk: pacientes que NO son míos con comentarios
// de riesgo sin ver. Los dos suman al número de la pestaña. practice_urgent:
// pacientes con comentarios de riesgo sin ver, míos o no (marca la pestaña
// como urgente; no suma). Solo perfiles clínicos y con la etapa prendida (si
// no, no vienen).
export type StaffInboxCount = {
  hc_pending: number; notices_pending: number; turnos_pending: number;
  recoveries_pending?: number; // pidieron contraseña y nadie les dio un código
  practice_pending?: number; practice_risk?: number; practice_urgent?: number;
};

// ── Vigencia de los vínculos ────────────────────────────────────────────────
// Una sola regla para el portal (cada cuenta) y para el panel (cada paciente):
// así las dos miradas no pueden contradecirse.

export type EligibilityPatient = { birth_date: string | null; discharge_date: string | null };
export type Eligibility = { ok: boolean; age: number | null; problem: string | null };

// Menor a cargo de un adulto responsable
export function guardianEligibility(p: EligibilityPatient, today = centerNow().date): Eligibility {
  if (!p.birth_date) return { ok: false, age: null, problem: "Falta la fecha de nacimiento del chico" };
  const age = ageOn(p.birth_date, today);
  if (age >= SELF_ACCESS_AGE) return { ok: false, age, problem: "Es mayor de edad" };
  if (p.discharge_date && p.discharge_date <= today) return { ok: false, age, problem: "Tiene el alta cargada" };
  return { ok: true, age, problem: null };
}

// Paciente adulto que usa el portal por su cuenta (vínculo "titular")
export function selfEligibility(p: EligibilityPatient, today = centerNow().date): Eligibility {
  if (!p.birth_date) return { ok: false, age: null, problem: "Falta la fecha de nacimiento del paciente" };
  const age = ageOn(p.birth_date, today);
  if (age < SELF_ACCESS_AGE) return { ok: false, age, problem: "Es menor de edad: entra por su adulto responsable" };
  if (p.discharge_date && p.discharge_date <= today) return { ok: false, age, problem: "Tiene el alta cargada" };
  return { ok: true, age, problem: null };
}

export type LinkValidityInput = {
  kind: string; // titular | representante_legal | autorizado
  account_dni: string;
  patient: (EligibilityPatient & { id: string; dni: string | null }) | null;
  guardian: { patient_id: string; dni: string | null; active: boolean } | null; // fila del adulto en la ficha
  adolescent_consent_at: string | null;
  blocked?: boolean; // adulto bloqueado por orden judicial para este paciente
};

// valid: el vínculo da acceso al portal hoy. hc_ok: derecho a pedir la copia
// del historial, que no se corta con el alta ni por la conformidad del
// adolescente (solo el propio paciente o su representante legal, menor de edad).
export function linkValidity(l: LinkValidityInput, today = centerNow().date): { valid: boolean; hc_ok: boolean } {
  if (l.blocked) return { valid: false, hc_ok: false };
  const p = l.patient;
  if (l.kind === "titular") {
    const same = !!p && normalizeDni(p.dni ?? "") === l.account_dni;
    return { valid: same && selfEligibility(p!, today).ok, hc_ok: same };
  }
  const g = l.guardian;
  const same = !!g && !!p && g.active && g.patient_id === p.id && normalizeDni(g.dni ?? "") === l.account_dni;
  let valid = same;
  if (valid && p) {
    const el = guardianEligibility(p, today);
    valid = el.ok && !((el.age ?? 0) >= 16 && !l.adolescent_consent_at);
  }
  const age = p?.birth_date ? ageOn(p.birth_date, today) : null;
  const hc_ok = same && l.kind === "representante_legal" && age !== null && age < SELF_ACCESS_AGE;
  return { valid, hc_ok };
}
