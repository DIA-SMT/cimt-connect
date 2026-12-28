// Cambios sobre un turno ya dado: cancelarlo y reprogramarlo.
//
// Reprogramar da un turno nuevo y cancela el anterior (no le cambia la fecha):
// así lo que la familia contestó por el portal y el recordatorio quedan con el
// turno viejo, y el nuevo arranca sin confirmar y sin avisar.
//
// Una política de la base puede dejar afuera la fila sin dar error: por eso
// cada cambio pide las filas que tocó y, si no vino ninguna, no se hizo.

import { type AgendaAppointment, type Modality, agendaErrorMessage, toMinutes } from "./agenda";

export type MoveTarget = {
  professional_id: string;
  appointment_date: string;
  appointment_time: string;
  duration_minutes: number;
  modality: Modality;
  consultation_type: AgendaAppointment["consultation_type"];
  reason: string;
};

export type MovableAppt = Pick<AgendaAppointment,
  "id" | "patient_id" | "professional_id" | "appointment_date" | "appointment_time" | "duration_minutes" | "status">;

export type MoveResult = { ok: true; id: string } | { ok: false; error: string };

// El cliente de Supabase (o el del modo de prueba)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

// Solo turnos sin cancelar y sin asistencia: uno con «presente» ya tiene su
// práctica registrada. false: no se canceló (falló o cambió mientras tanto)
export async function cancelAppointment(db: Db, id: string): Promise<boolean> {
  const { data, error } = await db.from("appointments").update({ status: "cancelado" })
    .eq("id", id).neq("status", "cancelado").is("attendance", null).select("id");
  return !error && !!data?.length;
}

/** ¿El horario nuevo pisa al que se está moviendo? (mismo profesional y día) */
export function overlapsItself(a: MovableAppt, t: MoveTarget): boolean {
  if (a.professional_id !== t.professional_id || a.appointment_date !== t.appointment_date) return false;
  const oldStart = toMinutes(a.appointment_time);
  const newStart = toMinutes(t.appointment_time);
  return newStart < oldStart + a.duration_minutes && newStart + t.duration_minutes > oldStart;
}

const CHANGED = "El turno cambió mientras tanto o ya tiene asistencia. Actualizá la agenda.";

export async function moveAppointment(db: Db, a: MovableAppt, t: MoveTarget): Promise<MoveResult> {
  const insert = async (): Promise<MoveResult> => {
    const { data, error } = await db.from("appointments")
      .insert({ ...t, patient_id: a.patient_id, status: "confirmado" }).select("id").single();
    return error || !data ? { ok: false, error: agendaErrorMessage(error?.message) } : { ok: true, id: String(data.id) };
  };

  // Correrlo unos minutos: la base no deja dar el nuevo con el viejo en pie
  if (overlapsItself(a, t)) {
    if (!(await cancelAppointment(db, a.id))) return { ok: false, error: CHANGED };
    const created = await insert();
    if (created.ok) return created;
    const { data, error } = await db.from("appointments").update({ status: a.status }).eq("id", a.id).select("id");
    return error || !data?.length
      ? { ok: false, error: `${created.error}. Además, el turno original quedó cancelado: volvé a darlo.` }
      : created;
  }

  // Si no se pisan, primero el nuevo: si falla, el original no se toca
  const created = await insert();
  if (!created.ok) return created;
  if (await cancelAppointment(db, a.id)) return created;
  return (await cancelAppointment(db, created.id))
    ? { ok: false, error: CHANGED }
    : { ok: false, error: "Se dio el turno nuevo, pero no se pudo cancelar el anterior: cancelalo a mano." };
}
