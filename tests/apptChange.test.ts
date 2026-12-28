// Reprogramar y cancelar turnos (src/lib/apptChange.ts) contra el cliente del
// mock, que aplica las reglas de la agenda (superposición y bloqueos).
// Correr con: bun test
import { beforeAll, describe, expect, test } from "bun:test";
import { mockSupabase as db } from "../src/integrations/supabase/mockClient";
import { type MovableAppt, type MoveTarget, cancelAppointment, moveAppointment } from "../src/lib/apptChange";
import { addDaysKey, centerNow, confirmedIds } from "../src/lib/portalRules";

const PRO = "pro-001";
const day = (n: number) => addDaysKey(centerNow().date, 200 + n);
const target = (date: string, time: string): MoveTarget => ({
  professional_id: PRO, appointment_date: date, appointment_time: time, duration_minutes: 30,
  modality: "presencial", consultation_type: "seguimiento", reason: "Sesión",
});

type Row = MovableAppt & { attendance?: string | null };
const get = async (id: string) => ((await db.from("appointments").select("*").eq("id", id)).data as unknown as Row[])[0];
async function book(date: string, time: string): Promise<Row> {
  const { data } = await db.from("appointments").insert({ ...target(date, time), patient_id: "p-x", status: "confirmado" }).select("*").single();
  return data as unknown as Row;
}

beforeAll(async () => { await db.auth.signInWithPassword({ email: "demo@cimt.local", password: "x" }); });

describe("reprogramar", () => {
  test("da el nuevo y cancela el anterior", async () => {
    const a = await book(day(1), "10:00");
    const r = await moveAppointment(db, a, target(day(2), "11:00"));
    if (!r.ok) throw new Error(r.error);
    expect((await get(a.id)).status).toBe("cancelado");
    expect(await get(r.id)).toMatchObject({ status: "confirmado", patient_id: "p-x", appointment_date: day(2) });
  });
  test("correrlo unos minutos no choca consigo mismo", async () => {
    const a = await book(day(3), "10:00");
    expect((await moveAppointment(db, a, target(day(3), "10:10"))).ok).toBe(true);
    expect((await get(a.id)).status).toBe("cancelado");
  });
  test("si el horario está ocupado, el original queda como estaba (se pise o no con el nuevo)", async () => {
    const a = await book(day(4), "10:00");
    await book(day(4), "10:30");
    for (const time of ["10:30", "10:10"]) {
      expect(await moveAppointment(db, a, target(day(4), time))).toEqual({ ok: false, error: "El profesional ya tiene un turno en ese horario" });
      expect((await get(a.id)).status).toBe("confirmado");
    }
  });
  test("si ya lo cancelaron, no queda un turno nuevo suelto", async () => {
    const a = await book(day(5), "10:00");
    await cancelAppointment(db, a.id);
    expect((await moveAppointment(db, a, target(day(6), "10:00"))).ok).toBe(false);
    const { data } = await db.from("appointments").select("*").eq("appointment_date", day(6)).neq("status", "cancelado");
    expect(data).toHaveLength(0);
  });
});

test("cancelar avisa si no cambió nada, y no toca uno con asistencia", async () => {
  const a = await book(day(7), "10:00");
  await db.from("appointments").update({ attendance: "presente" }).eq("id", a.id);
  expect(await cancelAppointment(db, a.id)).toBe(false);
  expect(await cancelAppointment(db, "no-existe")).toBe(false);
  expect((await get(a.id)).status).toBe("confirmado");
});

test("confirmado: vale la respuesta más nueva de cada turno", () => {
  expect([...confirmedIds([
    { appointment_id: "a", kind: "confirmo" }, { appointment_id: "b", kind: "no_puedo" },
    { appointment_id: "b", kind: "confirmo" }, { appointment_id: "a", kind: "no_puedo" },
  ])]).toEqual(["a"]);
});
