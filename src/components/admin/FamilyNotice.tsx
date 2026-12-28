import { useState } from "react";
import { MessageCircle, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PHONE_KIND_LABEL, acceptsWhatsApp } from "@/lib/contact";
import { type ApptContact, reminderPhone, reminderPhoneKind, whatsappLink } from "@/lib/reminders";

// «Avisarle a la familia» después de dar, reprogramar o cancelar un turno:
// WhatsApp con el mensaje escrito o el teléfono para llamar.
export function FamilyNotice({ appt, message, footnote }: { appt: ApptContact; message: string; footnote?: string }) {
  const [sent, setSent] = useState(false);
  const p = appt.patients;
  const phone = reminderPhone(appt);
  const kind = reminderPhoneKind(appt);
  const wa = whatsappLink(appt, undefined, message);
  const to = p && p.patient_type !== "adulto" && p.guardian_phone && phone === p.guardian_phone
    ? `${p.guardian_name ?? "el adulto responsable"} (adulto responsable)`
    : p ? `${p.first_name} ${p.last_name}` : "";

  return (
    <div className="space-y-2">
      <p className="text-sm font-semibold">Avisarle a la familia</p>
      {!phone ? (
        <p className="text-sm text-muted-foreground">La ficha no tiene teléfono cargado: cargalo en Datos para poder avisar.</p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">A {to} · {phone}{kind && ` · ${PHONE_KIND_LABEL[kind]}`}</p>
          {wa ? (
            <Button onClick={() => { window.open(wa, "_blank", "noopener"); setSent(true); }}
              className="w-full bg-[#1f8f4e] text-white hover:bg-[#18733e]">
              <MessageCircle className="mr-1.5 h-4 w-4" /> {sent ? "Abrir WhatsApp de nuevo" : "Avisar por WhatsApp"}
            </Button>
          ) : (
            <p className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              {acceptsWhatsApp(kind) ? "No pudimos leer el número para WhatsApp." : "Este teléfono no tiene WhatsApp."} Avisale por llamada.
            </p>
          )}
          <Button asChild variant="outline" className="w-full">
            <a href={`tel:${phone.replace(/[^\d+]/g, "")}`}><Phone className="mr-1.5 h-4 w-4" /> Llamar</a>
          </Button>
          {sent && <p role="status" className="text-xs text-muted-foreground">Se abrió WhatsApp con el mensaje escrito: falta tocar «Enviar».</p>}
          {footnote && <p className="text-xs text-muted-foreground">{footnote}</p>}
        </>
      )}
    </div>
  );
}
