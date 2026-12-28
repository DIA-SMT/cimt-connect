// Pestaña del panel en la dirección (src/components/admin/panelNav.ts).
// Correr con: bun test
import { expect, test } from "bun:test";
import { PANEL_TABS, parsePanelSearch } from "../src/components/admin/panelNav";

test("la dirección abre la pestaña pedida; una que no existe va al inicio", () => {
  for (const tab of PANEL_TABS) expect(parsePanelSearch({ tab })).toEqual({ tab });
  for (const tab of [undefined, "otra", 3, ["agenda"]]) expect(parsePanelSearch({ tab })).toEqual({});
});
