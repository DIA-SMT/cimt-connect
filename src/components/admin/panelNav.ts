import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useRouter, useRouterState } from "@tanstack/react-router";

// Navegación del panel: la pestaña va en la dirección (/admin?tab=pacientes) y
// la ficha abierta en el historial del navegador. Así "atrás" vuelve a donde se
// estaba y recargar no pierde el lugar. El id del paciente no va en la
// dirección para que no quede en registros ni en links copiados.

export const PANEL_TABS = ["resumen", "agenda", "solicitudes", "portal", "pacientes", "estadisticas", "dashboard", "rincon", "equipo"] as const;
export type PanelTab = (typeof PANEL_TABS)[number];
export type PortalView = "hc" | "notices" | "recovery";

export const PANEL_TAB_LABEL: Record<PanelTab, string> = {
  resumen: "Resumen", agenda: "Agenda", solicitudes: "Solicitudes", portal: "Portal", pacientes: "Pacientes",
  estadisticas: "Estadísticas", dashboard: "Dashboard", rincon: "Rincón social", equipo: "Equipo",
};

declare module "@tanstack/history" {
  interface HistoryState {
    /** Paciente cuya ficha está abierta en el panel */
    ficha?: string;
    /** Sección con la que se abre la pestaña Portal */
    portalView?: PortalView;
  }
}

export function parsePanelSearch(search: Record<string, unknown>): { tab?: PanelTab } {
  const tab = PANEL_TABS.find((t) => t === search.tab);
  return tab ? { tab } : {};
}

export function usePanelNav(tab: PanelTab) {
  const navigate = useNavigate();
  const router = useRouter();
  const patientId = useRouterState({ select: (s) => s.location.state.ficha ?? null });
  const portalView = useRouterState({ select: (s) => s.location.state.portalView });
  const here = useRef(tab);
  here.current = tab;

  const openTab = useCallback((next: PanelTab, view?: PortalView) => {
    const state = router.state.location.state;
    // Tocar la pestaña en la que ya se está no suma un paso al historial
    if (next === here.current && !view && !state.ficha) return;
    void navigate({
      to: "/admin", search: next === "resumen" ? {} : { tab: next },
      state: view ? { portalView: view } : {}, resetScroll: false,
    });
  }, [navigate, router]);

  const openPatient = useCallback((id: string) => {
    void navigate({ to: "/admin", search: true, state: (s) => ({ ...s, ficha: id }), resetScroll: false });
  }, [navigate]);

  // La ficha siempre se abre sumando un paso: cerrarla es volver uno atrás. El
  // doble clic no tiene que volver dos.
  const closing = useRef(false);
  const closePatient = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    window.setTimeout(() => { closing.current = false; }, 500);
    router.history.back();
  }, [router]);

  return { patientId, portalView, openTab, openPatient, closePatient };
}

// ── Búsqueda, filtros y día elegido ─────────────────────────────────────────
// Se recuerdan al cambiar de pestaña, solo en memoria: al salir del panel se
// borran (computadoras compartidas).

const kept = new Map<string, unknown>();

export function useKept<T>(key: string, initial: T | (() => T)) {
  const [value, setValue] = useState<T>(() =>
    kept.has(key) ? (kept.get(key) as T) : initial instanceof Function ? initial() : initial);
  useEffect(() => { kept.set(key, value); }, [key, value]);
  return [value, setValue] as const;
}

export function useForgetOnLeave() {
  useEffect(() => () => kept.clear(), []);
}
