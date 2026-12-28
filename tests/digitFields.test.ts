// Límite de números en teléfonos, DNI y edades (src/lib/digitFields.ts).
// Correr con: bun test
import { describe, expect, test } from "bun:test";
import { changedProblem, dniProblem, limitDigits, phoneProblem } from "../src/lib/digitFields";

// Como en el campo: cada tecla se agrega a lo que ya quedó
const type = (keys: string, rule: Parameters<typeof limitDigits>[1]) =>
  [...keys].reduce((v, k) => limitDigits(v + k, rule), "");

describe("lo que entra en el campo", () => {
  test("teléfono: hasta 10 números, sin letras ni signos", () => {
    expect(type("381-555 1234999", "phone")).toBe("3815551234");
    expect(type("abc", "phone")).toBe("");
  });
  test("teléfono con 0, +54 9 o 15: queda el mismo número de 10", () => {
    for (const raw of ["+54 9 381 555-1234", "0381 15 555-1234", "0381 555 1234", "3815551234"]) {
      expect(limitDigits(raw, "phone")).toBe("3815551234");
    }
    expect(type("+5493815551234", "phone")).toBe("3815551234");
    expect(type("03815551234", "phone")).toBe("3815551234");
    expect(limitDigits("3863 15 421234", "phone")).toBe("3863421234");
  });
  test("DNI hasta 8, edad hasta 3", () => {
    expect(type("30.111.222999", "dni")).toBe("30111222");
    expect(type("12345", 3)).toBe("123");
  });
});

describe("al guardar", () => {
  test("teléfono incompleto o con 15: dice qué corregir", () => {
    expect(phoneProblem("381 555-1234")).toBeNull();
    expect(phoneProblem("1145551234")).toBeNull();
    expect(phoneProblem("")).toBe("Escribí el teléfono");
    expect(phoneProblem("381555123")).toContain("falta 1 número");
    expect(phoneProblem("4251234")).toContain("faltan 3 números");
    expect(phoneProblem("4251234567")).toContain("característica");
    expect(phoneProblem(type("381155551234", "phone"))).toContain("sin el 15");
  });
  test("DNI de 7 u 8 números", () => {
    expect(dniProblem("30.111.222")).toBeNull();
    expect(dniProblem("5111222")).toBeNull();
    expect(dniProblem("511122")).toContain("7 u 8");
    expect(dniProblem("301112223")).toContain("7 u 8");
  });
  test("un dato viejo que no cumple no traba la ficha si no se tocó", () => {
    expect(changedProblem(phoneProblem, "4251234", "4251234")).toBeNull();
    expect(changedProblem(phoneProblem, "425123", "4251234")).not.toBeNull();
  });
});
