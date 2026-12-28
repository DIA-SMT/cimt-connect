import { useEffect, useState } from "react";
import { toast } from "sonner";
import { KeyRound, Loader2, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { stampLabel } from "@/lib/portal";
import { whatsappNumber } from "@/lib/reminders";
import {
  type RecoveryChannel, type StaffInviteResult, type StaffRecovery, RECOVERY_DAYS, dniWithDots, portalStaffApi,
} from "@/lib/portalStaff";
import { InviteResultView } from "./InviteResultView";

// Contraseña olvidada del Portal de familias. La familia la pide desde
// «¿Olvidaste tu contraseña?» (bandeja Portal → «Contraseñas») o llamando
// (botón en su fila de la ficha). El equipo le da un código y la familia elige
// una contraseña nueva: el equipo nunca la ve ni la elige.
// El código deja entrar a la cuenta: por WhatsApp solo a un teléfono de su
// ficha y en mano solo con el DNI a la vista (server/lib/recovery.ts lo revisa).

const radio = "flex min-h-10 cursor-pointer items-start gap-2 rounded-xl border border-border/60 p-2.5 text-sm has-[:checked]:border-primary has-[:checked]:bg-[color:var(--primary-soft)]";
const IN_HAND = "en-mano"; // opción del formulario; las otras son los teléfonos

const patientsLabel = (r: StaffRecovery) =>
  r.patients.map((p) => (p.self ? "sus propios turnos" : p.name)).join(", ");

export function RecoveryDialog({ accountId, onClose }: {
  accountId: string;
  /** changed: se generó un código (hay que volver a cargar la lista) */
  onClose: (changed: boolean) => void;
}) {
  const [row, setRow] = useState<StaffRecovery | null>(null);
  const [choice, setChoice] = useState<string | null>(null);
  const [dniSeen, setDniSeen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<StaffInviteResult | null>(null);

  // Datos frescos al abrir: el teléfono se pudo corregir recién en la ficha
  useEffect(() => {
    let cancelled = false;
    portalStaffApi.recoveryGet(accountId).then((r) => {
      if (cancelled) return;
      if (!r.ok) { setError(r.error); return; }
      setRow(r.data);
      setChoice(r.data.phones.find((p) => whatsappNumber(p)) ?? IN_HAND);
    });
    return () => { cancelled = true; };
  }, [accountId]);

  async function generate(e: React.FormEvent) {
    e.preventDefault();
    if (!row || !choice) return;
    setError(null);
    if (choice === IN_HAND && !dniSeen) { setError(`Para dárselo en mano, mirá el DNI de ${row.first_name}.`); return; }
    const how: RecoveryChannel = choice === IN_HAND
      ? { channel: "impresa", dni_seen: dniSeen }
      : { channel: "whatsapp", phone: choice };
    setSending(true);
    const r = await portalStaffApi.recoveryIssue(accountId, how);
    setSending(false);
    if (!r.ok) { setError(r.error); return; }
    setResult(r.data);
  }

  const phone = choice === IN_HAND ? null : choice;
  const noAccess = !!row && row.patients.length === 0;

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !sending) onClose(!!result); }}>
      <DialogContent className="max-h-[92vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl text-[color:var(--primary-deep)]">Contraseña nueva del portal</DialogTitle>
          <DialogDescription>
            Le das un código y {row?.first_name ?? "la persona"} elige su contraseña. Nadie del equipo la ve.
          </DialogDescription>
        </DialogHeader>

        {result && row ? (
          <InviteResultView result={result} personName={row.name} phone={phone} waNumber={whatsappNumber(phone)}
            channel={phone ? "whatsapp" : "impresa"} onClose={() => onClose(true)} />
        ) : !row ? (
          error
            ? <p role="alert" className="rounded-xl bg-[color:var(--status-occupied-bg)] px-3 py-2 text-sm font-semibold text-[oklch(0.48_0.19_25)]">{error}</p>
            : <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-primary" aria-label="Cargando" /></div>
        ) : (
          <form onSubmit={generate} className="space-y-5">
            <div className="rounded-xl bg-muted px-3 py-2 text-sm">
              <p className="font-bold">{row.name}</p>
              <p>DNI <span className="font-display text-lg font-bold tracking-wide">{dniWithDots(row.dni)}</span></p>
              {!noAccess && <p className="text-xs text-muted-foreground">Ve en el portal: {patientsLabel(row)}</p>}
            </div>

            {noAccess ? (
              <p className="rounded-xl bg-[color:var(--status-pending-bg)] px-3 py-2 text-sm text-[oklch(0.42_0.1_70)]">
                Esta cuenta hoy no ve a ningún paciente. Revisá en la ficha el DNI, la fecha de nacimiento y el alta antes de darle un código.
              </p>
            ) : (
              <>
                <fieldset className="space-y-2">
                  <legend className="mb-1 text-sm font-bold">Cómo se lo damos</legend>
                  {row.phones.map((p) => {
                    const wa = whatsappNumber(p);
                    return (
                      <label key={p} className={`${radio} ${!wa ? "cursor-not-allowed opacity-60" : ""}`}>
                        <input type="radio" name="recovery-how" disabled={!wa} checked={choice === p} onChange={() => setChoice(p)} className="mt-0.5" />
                        <span>
                          Por WhatsApp al {p}
                          <span className="block text-xs text-muted-foreground">
                            {wa ? "Es el teléfono de su ficha." : "Ese teléfono no sirve para WhatsApp: corregilo en la ficha."}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                  {row.shared_phone && (
                    <p className="text-xs text-muted-foreground">
                      Hay un teléfono en la ficha que también es de otra persona: el código le llegaría a ella, por eso no aparece.
                    </p>
                  )}
                  <label className={radio}>
                    <input type="radio" name="recovery-how" checked={choice === IN_HAND} onChange={() => setChoice(IN_HAND)} className="mt-0.5" />
                    Impreso, en mano
                  </label>
                  {choice === IN_HAND && (
                    <label className="flex items-center gap-2 pl-1 text-sm">
                      <input type="checkbox" checked={dniSeen} onChange={(e) => setDniSeen(e.target.checked)} />
                      {row.first_name} está en el centro y vi su DNI
                    </label>
                  )}
                </fieldset>
                <p className="text-xs text-muted-foreground">
                  Si te pide mandarlo a otro número, que venga con su DNI: con este código se entra a la cuenta. Vence en {RECOVERY_DAYS} días.
                </p>
                {row.code_sent && (
                  <p className="rounded-xl bg-[color:var(--status-pending-bg)] px-3 py-2 text-sm text-[oklch(0.42_0.1_70)]">
                    Ya tiene un código del {stampLabel(row.code_sent.at)}: si generás otro, ese deja de servir.
                  </p>
                )}
              </>
            )}

            {error && <p role="alert" className="rounded-xl bg-[color:var(--status-occupied-bg)] px-3 py-2 text-sm font-semibold text-[oklch(0.48_0.19_25)]">{error}</p>}

            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => onClose(false)} disabled={sending}>Cancelar</Button>
              <Button type="submit" disabled={noAccess || sending} className="rounded-full">
                {sending ? "Generando…" : "Generar código"}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

// En la ficha, junto a «Portal activo»: para quien llama o viene sin haberla pedido por el sitio
export function RecoveryButton({ accountId }: { accountId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" size="sm" variant="outline" className="h-8 rounded-full" onClick={() => setOpen(true)}>
        <KeyRound className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Olvidó la contraseña
      </Button>
      {open && <RecoveryDialog accountId={accountId} onClose={() => setOpen(false)} />}
    </>
  );
}

// Bandeja: quienes esperan un código, primero; después, los que ya lo tienen y no lo usaron
export function RecoveryList({ list, now, ago, onOpenPatient, onChanged }: {
  list: StaffRecovery[];
  now: number;
  ago: (iso: string, now: number) => string;
  onOpenPatient: (patientId: string) => void;
  onChanged: () => Promise<void>;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function dismiss(r: StaffRecovery) {
    if (!window.confirm(`¿Descartar el pedido de ${r.name}? Hacelo si ya pudo entrar o si no lo pidió.${r.code_sent ? " El código que tiene deja de servir." : ""}`)) return;
    setBusy(r.account_id);
    const res = await portalStaffApi.recoveryDismiss(r.account_id);
    if (res.ok) toast.success("Pedido descartado.");
    else toast.error(res.error);
    await onChanged();
    setBusy(null);
  }

  return (
    <>
      {list.length === 0 ? (
        <div className="py-16 text-center text-sm text-muted-foreground">Nadie está esperando una contraseña nueva.</div>
      ) : (
        <ul className="divide-y divide-border/60">
          {list.map((r) => (
            <li key={r.account_id} className="grid gap-2 p-4 md:px-5">
              <div className="flex flex-wrap items-center gap-2">
                <KeyRound className="h-4 w-4 shrink-0 text-[color:var(--primary-deep)]" aria-hidden />
                <span className="font-bold">{r.name}</span>
                <span className="text-xs text-muted-foreground">DNI {dniWithDots(r.dni)}</span>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${r.code_sent
                  ? "bg-[color:var(--primary-soft)] text-[color:var(--primary-deep)]"
                  : "bg-[color:var(--status-pending-bg)] text-[oklch(0.45_0.11_70)]"}`}>
                  {r.code_sent ? "Código dado" : "Espera un código"}
                </span>
                {r.requested_at && (
                  <span className="ml-auto text-xs text-muted-foreground" title={`Pedido el ${stampLabel(r.requested_at)}`}>{ago(r.requested_at, now)}</span>
                )}
              </div>
              <p className="text-sm text-foreground/80">
                {r.patients.length ? `Ve en el portal: ${patientsLabel(r)}.` : "Hoy no ve a ningún paciente: revisá su ficha."}
              </p>
              {r.code_sent && (
                <p className="text-xs text-muted-foreground">
                  Código del {stampLabel(r.code_sent.at)}{r.code_sent.by_email ? `, lo dio ${r.code_sent.by_email}` : ""}. Vence el {stampLabel(r.code_sent.expires_at)}. Todavía no lo usó.
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant={r.code_sent ? "outline" : "default"} disabled={!!busy} onClick={() => setOpenId(r.account_id)}>
                  <KeyRound className="mr-1" /> {r.code_sent ? "Generar otro código" : "Dar código nuevo"}
                </Button>
                <Button size="sm" variant="ghost" disabled={!!busy} aria-busy={busy === r.account_id} onClick={() => dismiss(r)}>Descartar</Button>
                {r.patients.map((p) => (
                  <Button key={p.id} size="sm" variant="ghost" className="h-8 px-2 text-xs" onClick={() => onOpenPatient(p.id)}>
                    <UserRound className="mr-1" /> Ficha de {p.name}
                  </Button>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}
      {openId && (
        <RecoveryDialog accountId={openId} onClose={(changed) => { setOpenId(null); if (changed) void onChanged(); }} />
      )}
    </>
  );
}
