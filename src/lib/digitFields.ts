// Campos de números (teléfono, DNI, edad…): cuántos dígitos entran y qué falta
// para que estén bien. El límite se aplica al escribir, pegar o dictar (prop
// `digits` de components/ui/input.tsx); los *Problem se usan al guardar.

import { arPhone10 } from "./portalRules";

/** "phone": 10 números con característica · "dni": hasta 8 · un número: esa cantidad */
export type DigitRule = "phone" | "dni" | number;

export const PHONE_DIGITS = 10;
export const DNI_DIGITS = 8;
export const PHONE_HELP = "10 números: característica y número, sin 0 ni 15. Ej.: 3815551234";

export const maxDigits = (rule: DigitRule) => (rule === "phone" ? PHONE_DIGITS : rule === "dni" ? DNI_DIGITS : rule);

export function limitDigits(raw: string, rule: DigitRule): string {
  const d = raw.replace(/\D/g, "");
  if (rule === "dni") return d.slice(0, DNI_DIGITS);
  if (rule !== "phone") return d.slice(0, rule);
  // Pegado o autocompletado con +54 9, 0 o 15: queda el número de 10
  if (d.length > PHONE_DIGITS) {
    const whole = arPhone10(raw);
    if (whole) return whole;
  }
  // Escrito de a uno: el 0 no entra, y el 54 9 se saca cuando ya sobran números
  let p = d.replace(/^0+/, "");
  if (p.length > PHONE_DIGITS && p.startsWith("54")) p = p.slice(2).replace(/^9/, "");
  return p.slice(0, PHONE_DIGITS);
}

const missing = (n: number) => (n === 1 ? "falta 1 número" : `faltan ${n} números`);

/** null si está bien. Acepta puntos, espacios y guiones */
export function phoneProblem(raw: string): string | null {
  const d = limitDigits(raw, "phone");
  if (!d) return "Escribí el teléfono";
  if (d.length < PHONE_DIGITS) return `Teléfono incompleto: ${missing(PHONE_DIGITS - d.length)} (con característica, ej.: 3815551234)`;
  if (!/^(11|2|3)/.test(d)) return "Teléfono: empezá por la característica, sin 0 (ej.: 381)";
  // Ningún número local de Tucumán ni de Buenos Aires empieza con 15
  if (/^(381|11)15/.test(d)) return "Teléfono: escribilo sin el 15 (ej.: 3815551234)";
  return null;
}

export function dniProblem(raw: string): string | null {
  return /^\d{7,8}$/.test(raw.replace(/\D/g, "")) ? null : "DNI inválido: tiene que tener 7 u 8 números";
}

// Al editar algo ya guardado: un teléfono o DNI viejo que no cumple no traba el
// resto de los cambios; solo se revisa si se tocó
export const changedProblem = (check: (raw: string) => string | null, value: string, saved: string | null | undefined) =>
  value.trim() === (saved ?? "").trim() ? null : check(value);

