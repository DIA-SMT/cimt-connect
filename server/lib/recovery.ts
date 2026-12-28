// Portal de familias — contraseña olvidada, lado del equipo.
// La familia la pide en «¿Olvidaste tu contraseña?» (api/portal/recovery deja
// la fecha en portal_accounts.recovery_requested_at) o llamando al centro. El
// equipo le da un código de recuperación y la familia elige una contraseña
// nueva en /portal/activar (api/portal/activation-complete, que además borra
// el pedido y cierra las otras sesiones).
//
// Quien tiene el código entra a la cuenta. Por eso: por WhatsApp solo a un
// teléfono que está en la ficha de la persona (nunca uno que mande el panel),
// en mano solo con el DNI visto hoy, y un profesional solo si ve a todos los
// pacientes de la cuenta. Queda quién lo dio (portal_invitations.issued_by_email).

import {
  type StaffRecovery, RECOVERY_DAYS, isValidDni, liveRecoveryCode, normalizeDni, recoveryOpen, samePhone,
} from "../../src/lib/portalRules";
import { INVITATION_MAX_FAILS, codeHash } from "./invitations";
import { type Ctx, PortalError, accountLinks, centerNow, formatCode, missingTable, newCode } from "./portal";
import { seesAllOf } from "./staffScope";

type StaffRef = { user_id: string; email: string; role?: string };
type AccountRow = {
  id: string; dni: string; first_name: string; last_name: string; active: boolean;
  recovery_requested_at: string | null; last_login_at: string | null;
};
type CodeRow = {
  id: string; account_id: string; created_at: string; expires_at: string;
  used_at: string | null; revoked_at: string | null; failed_attempts: number; issued_by_email: string | null;
};

const ACC_COLS = "id, dni, first_name, last_name, active, recovery_requested_at, last_login_at";
const CODE_COLS = "id, account_id, created_at, expires_at, used_at, revoked_at, failed_attempts, issued_by_email";
const LIST_MAX = 100;
const OFFLINE = "No pudimos conectar. Probá de nuevo.";
const NOT_FOUND = "No encontramos esa cuenta del portal.";
const NOT_ALL_MINE = "Esta cuenta tiene pacientes que no están a tu cargo: el código lo da Administración.";
const NO_ACCESS = "Esta cuenta hoy no ve a ningún paciente: revisá en la ficha el DNI, la fecha de nacimiento y el alta antes de darle un código.";

const isUuid = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f-]{36}$/i.test(s);

// Códigos de recuperación sin usar ni anular de estas cuentas
async function unusedCodes(ctx: Ctx, accountIds: string[]): Promise<CodeRow[]> {
  if (!accountIds.length) return [];
  const { data, error } = await ctx.admin.from("portal_invitations").select(CODE_COLS)
    .eq("purpose", "recuperacion").in("account_id", accountIds).is("used_at", null).is("revoked_at", null);
  if (error) throw new PortalError(503, OFFLINE);
  return (data ?? []) as CodeRow[];
}

// Cuentas activas que pidieron contraseña y todavía no entraron, con sus
// códigos. El que espera hace más tiempo, primero
async function openRequests(ctx: Ctx): Promise<{ acc: AccountRow; codes: CodeRow[] }[]> {
  const { data, error } = await ctx.admin.from("portal_accounts").select(ACC_COLS)
    .eq("active", true).not("recovery_requested_at", "is", null)
    .order("recovery_requested_at", { ascending: true }).limit(LIST_MAX);
  if (error) throw new PortalError(503, OFFLINE);
  const accounts = ((data ?? []) as AccountRow[]).filter((a) => recoveryOpen(a.recovery_requested_at, a.last_login_at));
  const codes = await unusedCodes(ctx, accounts.map((a) => a.id));
  return accounts.map((acc) => ({ acc, codes: codes.filter((c) => c.account_id === acc.id) }));
}

const liveCode = (acc: AccountRow, codes: CodeRow[]) =>
  liveRecoveryCode(codes, recoveryOpen(acc.recovery_requested_at, acc.last_login_at) ? acc.recovery_requested_at : null, INVITATION_MAX_FAILS);

// La fila que ve el equipo: a quién corresponde la cuenta y a qué teléfonos
// de la ficha se le puede mandar el código
async function toRecovery(ctx: Ctx, acc: AccountRow, codes: CodeRow[]): Promise<StaffRecovery> {
  const links = (await accountLinks(ctx, acc)).filter((l) => l.valid && l.patient);
  const ids = [...new Set(links.map((l) => l.patient_id))];
  const selfIds = links.filter((l) => l.self).map((l) => l.patient_id);
  const ownRows = new Set(links.map((l) => l.guardian_id).filter((x): x is string => !!x));
  const none = Promise.resolve({ data: [], error: null });
  const [guardianRes, selfRes, blockRes] = await Promise.all([
    // También los adultos que se quitaron de la ficha
    ids.length ? ctx.admin.from("patient_guardians").select("id, patient_id, dni, phone").in("patient_id", ids) : none,
    selfIds.length ? ctx.admin.from("patients").select("id, phone, guardian_phone").in("id", selfIds) : none,
    ids.length ? ctx.admin.from("portal_guardian_blocks").select("patient_id, guardian_id, dni").is("lifted_at", null).in("patient_id", ids) : none,
  ]);
  if (guardianRes.error || selfRes.error || (blockRes.error && !missingTable(blockRes.error))) throw new PortalError(503, OFFLINE);
  const guardians = (guardianRes.data ?? []) as { id: string; patient_id: string; dni: string | null; phone: string | null }[];
  const blocks = (blockRes.data ?? []) as { patient_id: string; guardian_id: string | null; dni: string }[];
  // Teléfonos de adultos con un bloqueo por orden judicial para estos pacientes
  const blockedPhones = guardians
    .filter((g) => blocks.some((b) => b.patient_id === g.patient_id && (b.guardian_id === g.id || b.dni === normalizeDni(g.dni ?? ""))))
    .map((g) => g.phone);

  const phones: string[] = [];
  let shared = false;
  // Si el número también es de otra persona, el código le llegaría a ella
  const add = (raw: string | null, others: (string | null)[]) => {
    const phone = (raw ?? "").trim();
    if (!phone) return;
    if (others.some((x) => samePhone(phone, x))) shared = true;
    else if (!phones.some((p) => samePhone(p, phone))) phones.push(phone);
  };
  for (const g of guardians.filter((x) => ownRows.has(x.id))) add(g.phone, blockedPhones);
  // En fichas de cuando era chico, el teléfono suele ser el de la familia
  for (const p of (selfRes.data ?? []) as { id: string; phone: string | null; guardian_phone: string | null }[]) {
    add(p.phone, [p.guardian_phone, ...guardians.filter((g) => g.patient_id === p.id && normalizeDni(g.dni ?? "") !== acc.dni).map((g) => g.phone)]);
  }

  const code = liveCode(acc, codes);
  return {
    account_id: acc.id,
    name: `${acc.first_name} ${acc.last_name}`.trim(),
    first_name: acc.first_name,
    dni: acc.dni,
    requested_at: recoveryOpen(acc.recovery_requested_at, acc.last_login_at) ? acc.recovery_requested_at : null,
    code_sent: code ? { at: code.created_at, by_email: code.issued_by_email, expires_at: code.expires_at } : null,
    patients: links.map((l) => ({ id: l.patient_id, name: `${l.patient!.first_name} ${l.patient!.last_name}`, self: l.self })),
    phones,
    shared_phone: shared,
  };
}

const patientIds = (r: StaffRecovery) => r.patients.map((p) => p.id);

/** Bandeja: pedidos de contraseña abiertos que esta persona puede resolver. */
export async function staffRecoveryList(ctx: Ctx, staff: StaffRef): Promise<StaffRecovery[]> {
  const rows = await Promise.all((await openRequests(ctx)).map(({ acc, codes }) => toRecovery(ctx, acc, codes)));
  const mine = await Promise.all(rows.map((r) => seesAllOf(ctx, staff, patientIds(r))));
  return rows.filter((_, i) => mine[i]);
}

/** Cuántos esperan un código (para quien ve todo; el profesional los cuenta de su lista). */
export async function staffRecoveryPendingCount(ctx: Ctx): Promise<number> {
  return (await openRequests(ctx)).filter(({ acc, codes }) => !liveCode(acc, codes)).length;
}

async function accountFor(ctx: Ctx, staff: StaffRef, accountId: unknown): Promise<{ acc: AccountRow; codes: CodeRow[]; row: StaffRecovery }> {
  if (!isUuid(accountId)) throw new PortalError(400, "Pedido inválido");
  const { data, error } = await ctx.admin.from("portal_accounts").select(ACC_COLS).eq("id", accountId).maybeSingle();
  if (error) throw new PortalError(503, OFFLINE);
  const acc = data as AccountRow | null;
  if (!acc || !isValidDni(acc.dni)) throw new PortalError(404, NOT_FOUND);
  const codes = await unusedCodes(ctx, [acc.id]);
  const row = await toRecovery(ctx, acc, codes);
  if (!(await seesAllOf(ctx, staff, patientIds(row)))) throw new PortalError(403, NOT_ALL_MINE);
  return { acc, codes, row };
}

/** Los datos de una cuenta para el diálogo (bandeja o ficha). */
export async function staffRecoveryGet(ctx: Ctx, staff: StaffRef, body: Record<string, unknown>): Promise<StaffRecovery> {
  return (await accountFor(ctx, staff, body.account_id)).row;
}

/** Genera el código (se devuelve una sola vez) y anula los anteriores. */
export async function staffRecoveryIssue(ctx: Ctx, staff: StaffRef, body: Record<string, unknown>) {
  const { acc, codes, row } = await accountFor(ctx, staff, body.account_id);
  if (!acc.active) throw new PortalError(409, "La cuenta de esta persona está pausada. Reactivala antes de darle un código.");
  if (!row.patients.length) throw new PortalError(409, NO_ACCESS);

  const inHand = body.channel === "impresa";
  let phone: string | null = null;
  if (inHand) {
    if (body.dni_seen !== true) throw new PortalError(400, "Para dárselo en mano, mirá su DNI.");
  } else if (body.channel === "whatsapp") {
    phone = row.phones.find((p) => p === body.phone) ?? null;
    if (!phone) throw new PortalError(400, "Ese teléfono no está en su ficha. Actualizá y elegí uno de la lista, o dáselo en mano.");
  } else {
    throw new PortalError(400, "Elegí cómo le das el código.");
  }

  const code = newCode();
  const expiresAt = new Date(Date.now() + RECOVERY_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const { error } = await ctx.admin.from("portal_invitations").insert({
    code_hash: codeHash(ctx, code),
    dni: acc.dni,
    purpose: "recuperacion",
    first_name: acc.first_name,
    last_name: acc.last_name,
    account_id: acc.id,
    children: [],
    phone,
    in_person: inHand,
    channel: inHand ? "impresa" : "whatsapp",
    identity_checked_on: inHand ? centerNow().date : null,
    issued_by_email: staff.email,
    expires_at: expiresAt,
  });
  if (error) throw new PortalError(503, "No se pudo generar el código. Probá de nuevo.");
  // Recién con el nuevo guardado se anulan los anteriores
  if (codes.length) {
    const { error: oldErr } = await ctx.admin.from("portal_invitations")
      .update({ revoked_at: new Date().toISOString() }).in("id", codes.map((c) => c.id));
    if (oldErr) console.error("[portal] no se pudieron anular los códigos de recuperación anteriores:", oldErr.code ?? "");
  }
  return {
    code: formatCode(code),
    raw_code: code,
    purpose: "recuperacion" as const,
    expires_at: expiresAt,
    first_name: acc.first_name,
    children: [] as string[], // no suma a nadie: sigue viendo lo mismo
    replaced: codes.some((c) => Date.parse(c.expires_at) > Date.now() && c.failed_attempts < INVITATION_MAX_FAILS),
  };
}

/** Descarta el pedido (ya pudo entrar, o no lo pidió) y anula el código si había. */
export async function staffRecoveryDismiss(ctx: Ctx, staff: StaffRef, body: Record<string, unknown>): Promise<{ ok: true }> {
  const { acc, codes } = await accountFor(ctx, staff, body.account_id);
  if (codes.length) {
    const { error } = await ctx.admin.from("portal_invitations")
      .update({ revoked_at: new Date().toISOString() }).in("id", codes.map((c) => c.id));
    if (error) throw new PortalError(503, OFFLINE);
  }
  const { error } = await ctx.admin.from("portal_accounts")
    .update({ recovery_requested_at: null, updated_at: new Date().toISOString() }).eq("id", acc.id);
  if (error) throw new PortalError(503, OFFLINE);
  return { ok: true };
}
