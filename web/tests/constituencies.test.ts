import { expect, it } from "vitest";
import { CONSTITUENCIES } from "@/lib/constituencies";
import { REGIONS } from "@/lib/domain";

it("covers all 276 seats exactly once across the 16 regions", () => {
  const seats = REGIONS.flatMap((r) => CONSTITUENCIES[r]);
  expect(seats).toHaveLength(276);
  expect(new Set(seats).size).toBe(276);
  expect(Object.fromEntries(REGIONS.map((r) => [r, CONSTITUENCIES[r].length]))).toEqual({
    Ahafo: 6, Ashanti: 47, Bono: 12, "Bono East": 11, Central: 23, Eastern: 33,
    "Greater Accra": 34, "North East": 6, Northern: 18, Oti: 9, Savannah: 7,
    "Upper East": 15, "Upper West": 11, Volta: 18, Western: 17, "Western North": 9,
  });
  expect(CONSTITUENCIES.Oti).toContain("Guan");
  expect(CONSTITUENCIES["Upper East"]).toContain("Nabdam");
  expect(CONSTITUENCIES["Upper West"]).toContain("Sissala West");
});
