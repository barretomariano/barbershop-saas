import { describe, expect, it } from "vitest";
import { rutaPropia } from "./instalar";

describe("link propio de la barbería", () => {
  const en = (pathname: string, hash = "") => ({ pathname, search: "", hash });
  it("desde el link general lleva al de la barbería y ahí se queda", () => {
    expect(rutaPropia("el-corte", en("/"))).toBe("/b/el-corte/");
    expect(rutaPropia("el-corte", en("/b/el-corte/"))).toBeNull();
    expect(rutaPropia("el-corte", en("/b/el-corte"))).toBeNull();
    expect(rutaPropia("el-corte", en("/b/el-corte-2/", "#x"))).toBe("/b/el-corte/#x");
  });
});
