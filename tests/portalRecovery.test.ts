// Pruebas de la contraseña olvidada del Portal de familias: las reglas
// (src/lib/portalRules.ts), el servidor (server/lib/recovery.ts) contra una
// base de prueba en memoria, y el recorrido completo en el modo mock.
// Correr con: bun test
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type Ctx, PortalError } from "../server/lib/portal";
import { codeHash } from "../server/lib/invitations";
import {
  staffRecoveryDismiss, staffRecoveryGet, staffRecoveryIssue, staffRecoveryList, staffRecoveryPendingCount,
} from "../server/lib/recovery";
import { type RecoveryCode, RECOVERY_DAYS, addDaysKey, centerNow, liveRecoveryCode, recoveryOpen } from "../src/lib/portalRules";
import { type StaffInviteResult, inviteMessage } from "../src/lib/portalStaff";

const HOUR = 3_600_000;
const ago = (h: number) => new Date(Date.now() - h * HOUR).toISOString();
const ahead = (h: number) => new Date(Date.now() + h * HOUR).toISOString();

describe("reglas", () => {
  test("el pedido se cierra solo si después entró con su contraseña", () => {
    expect(recoveryOpen(null, null)).toBe(false);
    expect(recoveryOpen(ago(2), null)).toBe(true);
    expect(recoveryOpen(ago(2), ago(5))).toBe(true);
    expect(recoveryOpen(ago(5), ago(2))).toBe(false);
  });
  test("un código sirve si no se usó, no se anuló, no venció y es posterior al último pedido", () => {
    const code = (extra: Partial<RecoveryCode> = {}): RecoveryCode =>
      ({ created_at: ago(1), expires_at: ahead(48), used_at: null, revoked_at: null, failed_attempts: 0, ...extra });
    expect(liveRecoveryCode([code()], ago(2), 5)).not.toBeNull();
    expect(liveRecoveryCode([code()], null, 5)).not.toBeNull();
    for (const bad of [{ used_at: ago(0.5) }, { revoked_at: ago(0.5) }, { expires_at: ago(0.1) }, { failed_attempts: 5 }]) {
      expect(liveRecoveryCode([code(bad)], ago(2), 5)).toBeNull();
    }
    // Volvió a pedirlo después de ese código: hay que darle otro
    expect(liveRecoveryCode([code()], ago(0.5), 5)).toBeNull();
  });
});

// ── Servidor ────────────────────────────────────────────────────────────────

type Row = Record<string, unknown>;
type Result = { data: unknown; error: { code: string; message: string } | null };

class FakeQuery implements PromiseLike<Result> {
  private filters: ((r: Row) => boolean)[] = [];
  private op: "select" | "insert" | "update" = "select";
  private payload: Row = {};
  private one = false;

  constructor(private tables: Record<string, Row[]>, private table: string) {}

  select() { return this; }
  insert(row: Row) { this.op = "insert"; this.payload = row; return this; }
  update(patch: Row) { this.op = "update"; this.payload = patch; return this; }
  eq(c: string, v: unknown) { this.filters.push((r) => r[c] === v); return this; }
  neq(c: string, v: unknown) { this.filters.push((r) => r[c] !== v); return this; }
  in(c: string, vs: unknown[]) { this.filters.push((r) => vs.includes(r[c])); return this; }
  is(c: string, v: null) { this.filters.push((r) => (r[c] ?? null) === v); return this; }
  not(c: string, _op: string, v: null) { this.filters.push((r) => (r[c] ?? null) !== v); return this; }
  order() { return this; }
  limit() { return this; }
  maybeSingle() { this.one = true; return this; }

  then<A = Result, B = never>(ok?: ((v: Result) => A | PromiseLike<A>) | null, fail?: ((e: unknown) => B | PromiseLike<B>) | null) {
    return Promise.resolve().then(() => this.run()).then(ok, fail);
  }

  private run(): Result {
    const rows = (this.tables[this.table] ??= []);
    if (this.op === "insert") {
      rows.push({ id: randomUUID(), created_at: new Date().toISOString(), used_at: null, revoked_at: null, failed_attempts: 0, ...this.payload });
      return { data: null, error: null };
    }
    const out = rows.filter((r) => this.filters.every((f) => f(r)));
    if (this.op === "update") {
      for (const r of out) Object.assign(r, this.payload);
      return { data: null, error: null };
    }
    return { data: this.one ? out[0] ?? null : out, error: null };
  }
}

const KID = randomUUID();
const BROTHER = randomUUID();
const ADULT = randomUUID();
const G_KID = randomUUID();
const G_BROTHER = randomUUID();
const ACC = randomUUID();
const ACC_ADULT = randomUUID();
const PRO = randomUUID();
const ADMIN = { user_id: "u-admin", email: "admin@cimt.local", role: "administracion" };
const PRO_STAFF = { user_id: "u-pro", email: "pro@cimt.local", role: "profesional" };
let tables: Record<string, Row[]>;
let ctx: Ctx;
let mine: string[] = []; // pacientes del profesional

const birth = (years: number) => addDaysKey(centerNow().date, -Math.round(years * 365.25) - 30);

function account(extra: Row = {}): Row {
  return {
    id: ACC, dni: "30111222", first_name: "Laura", last_name: "Gómez", active: true,
    recovery_requested_at: ago(2), last_login_at: ago(200), ...extra,
  };
}

async function failure(p: Promise<unknown>): Promise<PortalError> {
  try {
    await p;
  } catch (e) {
    if (e instanceof PortalError) return e;
    throw e;
  }
  throw new Error("se esperaba un error");
}

beforeEach(() => {
  tables = {
    portal_accounts: [account()],
    portal_invitations: [],
    portal_guardian_blocks: [],
    portal_links: [
      { id: "l1", account_id: ACC, patient_id: KID, guardian_id: G_KID, relationship_kind: "representante_legal", revoked_at: null },
      { id: "l2", account_id: ACC, patient_id: BROTHER, guardian_id: G_BROTHER, relationship_kind: "representante_legal", revoked_at: null },
    ],
    patients: [
      { id: KID, first_name: "Martín", last_name: "Gómez", dni: null, birth_date: birth(9), discharge_date: null, phone: null, guardian_phone: null },
      { id: BROTHER, first_name: "Valentina", last_name: "Gómez", dni: null, birth_date: birth(6), discharge_date: null, phone: null, guardian_phone: null },
      { id: ADULT, first_name: "Diego", last_name: "Paz", dni: "33444555", birth_date: birth(25), discharge_date: null, phone: "381 555-9000", guardian_phone: null },
    ],
    patient_guardians: [
      { id: G_KID, patient_id: KID, dni: "30111222", active: true, phone: "381 555-2041" },
      { id: G_BROTHER, patient_id: BROTHER, dni: "30111222", active: true, phone: "0381 15 5552041" }, // el mismo, escrito distinto
    ],
    professionals: [{ id: PRO, user_id: "u-pro" }],
  };
  const db = {
    from: (t: string) => new FakeQuery(tables, t),
    // Al profesional le corresponden los pacientes que diga «mine»
    rpc: async (_name: string, a: { p_patients: string[] }) => ({ data: a.p_patients.filter((id) => mine.includes(id)), error: null }),
  };
  ctx = { admin: db, pepper: "p".repeat(40) } as unknown as Ctx;
  mine = [];
});

describe("servidor: la bandeja", () => {
  test("muestra quién la pidió, qué ve y un solo teléfono aunque esté escrito distinto", async () => {
    const [r, ...rest] = await staffRecoveryList(ctx, ADMIN);
    expect(rest).toEqual([]);
    expect(r).toMatchObject({ account_id: ACC, name: "Laura Gómez", dni: "30111222", phones: ["381 555-2041"], shared_phone: false, code_sent: null });
    expect(r.patients.map((p) => p.name)).toEqual(["Martín Gómez", "Valentina Gómez"]);
    expect(await staffRecoveryPendingCount(ctx)).toBe(1);
  });

  test("no aparece si después pudo entrar, si no lo pidió o si la cuenta está pausada", async () => {
    for (const extra of [{ last_login_at: ago(1) }, { recovery_requested_at: null }, { active: false }]) {
      tables.portal_accounts = [account(extra)];
      expect(await staffRecoveryList(ctx, ADMIN)).toEqual([]);
      expect(await staffRecoveryPendingCount(ctx)).toBe(0);
    }
  });

  test("un profesional solo la ve y la resuelve si están a su cargo todos los pacientes de la cuenta", async () => {
    mine = [KID];
    expect(await staffRecoveryList(ctx, PRO_STAFF)).toEqual([]);
    for (const act of [staffRecoveryGet, staffRecoveryDismiss]) {
      expect((await failure(act(ctx, PRO_STAFF, { account_id: ACC }))).status).toBe(403);
    }
    expect((await failure(staffRecoveryIssue(ctx, PRO_STAFF, { account_id: ACC, channel: "impresa", dni_seen: true }))).status).toBe(403);
    expect(tables.portal_invitations).toEqual([]);
    mine = [KID, BROTHER];
    expect((await staffRecoveryList(ctx, PRO_STAFF)).length).toBe(1);
    expect((await staffRecoveryIssue(ctx, PRO_STAFF, { account_id: ACC, channel: "impresa", dni_seen: true })).purpose).toBe("recuperacion");
  });
});

describe("servidor: dar el código", () => {
  test("por WhatsApp a un teléfono de la ficha: queda guardado solo el hash, por 3 días, y deja de contar como pendiente", async () => {
    const out = await staffRecoveryIssue(ctx, ADMIN, { account_id: ACC, channel: "whatsapp", phone: "381 555-2041" });
    expect(out.raw_code.length).toBe(10);
    expect(out.replaced).toBe(false);
    const inv = tables.portal_invitations[0];
    expect(inv).toMatchObject({
      purpose: "recuperacion", account_id: ACC, dni: "30111222", code_hash: codeHash(ctx, out.raw_code),
      channel: "whatsapp", phone: "381 555-2041", in_person: false, identity_checked_on: null, issued_by_email: ADMIN.email,
    });
    expect(JSON.stringify(inv).includes(out.raw_code)).toBe(false);
    expect(Math.round((Date.parse(out.expires_at) - Date.now()) / (24 * HOUR))).toBe(RECOVERY_DAYS);
    expect(await staffRecoveryPendingCount(ctx)).toBe(0);
    expect((await staffRecoveryList(ctx, ADMIN))[0].code_sent?.by_email).toBe(ADMIN.email);
  });

  test("no acepta un teléfono que no está en la ficha, ni en mano sin ver el DNI", async () => {
    for (const how of [{ channel: "whatsapp", phone: "381 555-0000" }, { channel: "whatsapp" }, { channel: "impresa" }, { channel: "impresa", dni_seen: "si" }, {}]) {
      expect((await failure(staffRecoveryIssue(ctx, ADMIN, { account_id: ACC, ...how }))).status).toBe(400);
    }
    expect(tables.portal_invitations).toEqual([]);
  });

  test("un código nuevo anula el anterior, pero no una invitación para sumar chicos", async () => {
    tables.portal_invitations.push({ id: "inv-vincular", purpose: "vincular", account_id: ACC, used_at: null, revoked_at: null, created_at: ago(1), expires_at: ahead(24), failed_attempts: 0 });
    await staffRecoveryIssue(ctx, ADMIN, { account_id: ACC, channel: "impresa", dni_seen: true });
    const second = await staffRecoveryIssue(ctx, ADMIN, { account_id: ACC, channel: "impresa", dni_seen: true });
    expect(second.replaced).toBe(true);
    expect(tables.portal_invitations.map((i) => [i.purpose, !!i.revoked_at])).toEqual([["vincular", false], ["recuperacion", true], ["recuperacion", false]]);
  });

  test("con la cuenta pausada o sin ningún paciente vigente no se da", async () => {
    tables.portal_accounts = [account({ active: false })];
    expect((await failure(staffRecoveryIssue(ctx, ADMIN, { account_id: ACC, channel: "impresa", dni_seen: true }))).status).toBe(409);
    tables.portal_accounts = [account()];
    for (const p of tables.patients) p.discharge_date = addDaysKey(centerNow().date, -1);
    expect((await failure(staffRecoveryIssue(ctx, ADMIN, { account_id: ACC, channel: "impresa", dni_seen: true }))).status).toBe(409);
    expect((await failure(staffRecoveryIssue(ctx, ADMIN, { account_id: randomUUID(), channel: "impresa", dni_seen: true }))).status).toBe(404);
    expect((await failure(staffRecoveryIssue(ctx, ADMIN, { account_id: "x", channel: "impresa", dni_seen: true }))).status).toBe(400);
  });

  test("no ofrece un teléfono que también es de otra persona", async () => {
    // Alguien con un bloqueo judicial para ese chico comparte el número
    tables.patient_guardians.push({ id: "g-otro", patient_id: KID, dni: "28999888", active: false, phone: "3815552041" });
    tables.portal_guardian_blocks.push({ patient_id: KID, guardian_id: "g-otro", dni: "28999888", lifted_at: null });
    expect(await staffRecoveryGet(ctx, ADMIN, { account_id: ACC })).toMatchObject({ phones: [], shared_phone: true });

    // Paciente adulto: su teléfono es el de su mamá en la ficha
    tables.portal_accounts.push(account({ id: ACC_ADULT, dni: "33444555", first_name: "Diego", last_name: "Paz" }));
    tables.portal_links.push({ id: "l3", account_id: ACC_ADULT, patient_id: ADULT, guardian_id: null, relationship_kind: "titular", revoked_at: null });
    expect(await staffRecoveryGet(ctx, ADMIN, { account_id: ACC_ADULT })).toMatchObject({ phones: ["381 555-9000"], shared_phone: false });
    tables.patient_guardians.push({ id: "g-mama", patient_id: ADULT, dni: "20111222", active: false, phone: "381 555 9000" });
    expect(await staffRecoveryGet(ctx, ADMIN, { account_id: ACC_ADULT })).toMatchObject({ phones: [], shared_phone: true });
  });

  test("descartar cierra el pedido y anula el código", async () => {
    await staffRecoveryIssue(ctx, ADMIN, { account_id: ACC, channel: "impresa", dni_seen: true });
    await staffRecoveryDismiss(ctx, ADMIN, { account_id: ACC });
    expect(tables.portal_accounts[0].recovery_requested_at).toBeNull();
    expect(!!tables.portal_invitations[0].revoked_at).toBe(true);
    expect(await staffRecoveryList(ctx, ADMIN)).toEqual([]);
  });
});

test("el mensaje de WhatsApp dice para qué es, no nombra pacientes y avisa qué hacer si no lo pidió", () => {
  const r: StaffInviteResult = { code: "12345 67890", raw_code: "1234567890", purpose: "recuperacion", expires_at: ahead(72), first_name: "Laura", children: [] };
  const m = inviteMessage(r);
  for (const part of ["contraseña nueva", "12345 67890", "/portal/activar#c=1234567890", "No le pases este código a nadie", "Si no lo pediste"]) {
    expect({ part, found: m.includes(part) }).toEqual({ part, found: true });
  }
  expect(m.includes("turnos")).toBe(false);
});

// ── Recorrido completo en el mock ───────────────────────────────────────────

class MemoryStorage {
  private m = new Map<string, string>();
  get length() { return this.m.size; }
  clear() { this.m.clear(); }
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  removeItem(k: string) { this.m.delete(k); }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
}

describe("recorrido en el mock", () => {
  const g = globalThis as unknown as Record<string, unknown>;
  const realSetTimeout = globalThis.setTimeout;
  const hadWindow = "window" in g;
  const local = new MemoryStorage();
  const session = new MemoryStorage();
  let mock: typeof import("../src/integrations/supabase/mockPortal");

  // El mock guarda en localStorage y sessionStorage: acá, en memoria y sin esperas
  beforeAll(async () => {
    g.setTimeout = ((fn: (...a: unknown[]) => void, _ms?: number, ...args: unknown[]) => realSetTimeout(fn, 0, ...args)) as never;
    g.window = { localStorage: local, sessionStorage: session };
    mock = await import("../src/integrations/supabase/mockPortal");
  });
  afterAll(() => {
    g.setTimeout = realSetTimeout;
    if (!hadWindow) delete g.window;
  });
  beforeEach(() => { mock.resetDemo(); local.clear(); session.clear(); });

  test("la pide, el equipo le da un código, elige otra y entra solo con la nueva", async () => {
    const before = (await mock.staffInboxCount()).recoveries_pending!;
    expect((await mock.requestRecovery("30111222")).ok).toBe(true);
    expect((await mock.staffInboxCount()).recoveries_pending).toBe(before + 1);

    const got = await mock.staffRecoveryGet("acc-laura");
    if (!got.ok) throw new Error(got.error);
    const code = await mock.staffRecoveryIssue("acc-laura", { channel: "whatsapp", phone: got.data.phones[0] }, "demo@cimt.local");
    if (!code.ok) throw new Error(code.error);
    expect((await mock.staffInboxCount()).recoveries_pending).toBe(before);

    const done = await mock.activationComplete({ dni: "30111222", code: code.data.raw_code, password: "nueva123", password_repeat: "nueva123" });
    expect(done.ok).toBe(true);
    const inbox = await mock.staffInbox();
    expect(inbox.ok && inbox.data.recoveries!.some((r) => r.account_id === "acc-laura")).toBe(false);
    expect((await mock.login("30111222", "familia2026")).ok).toBe(false);
    expect((await mock.login("30111222", "nueva123")).ok).toBe(true);
    // El código no sirve dos veces
    expect((await mock.activationCheck("30111222", code.data.raw_code)).ok).toBe(false);
  });
});
