import { describe, expect, it } from "vitest";
import { EQUIVALENT, IDENTICAL, POSSIBLE, REJECTED, matchProduct } from "../src/index.js";

const REF = { brand: "Apple", model: "iPhone 13", storage: "128GB", condition: "new" };

describe("matching", () => {
  it("identical requires all required attributes known and equal", () => expect(matchProduct(REF, { ...REF }, "phone").matchClass).toBe(IDENTICAL));
  it("an unknown attribute is never identical", () => {
    const r = matchProduct(REF, { ...REF, storage: null }, "phone");
    expect(r.matchClass).toBe(POSSIBLE);
    expect(r.unknown).toEqual(["storage"]);
  });
  it("condition mismatch is rejected", () => {
    const r = matchProduct(REF, { ...REF, condition: "used" }, "phone");
    expect(r.matchClass).toBe(REJECTED);
    expect(r.differing).toContain("condition");
  });
  it("different model, same function is equivalent", () =>
    expect(matchProduct(REF, { ...REF, model: "Galaxy S23", brand: "Samsung" }, "phone").matchClass).toBe(EQUIVALENT));
  it("case and whitespace insensitive", () => expect(matchProduct(REF, { ...REF, brand: " apple " }, "phone").matchClass).toBe(IDENTICAL));
  it("different kind of item is rejected even with the same brand word", () => {
    const sandal = { brand: "Hero", model: "RDM", condition: "new", type: "sandal" };
    const motor = { brand: "Hero", model: "Xpulse 200", condition: "new", type: "sepeda motor" };
    expect(matchProduct(sandal, motor).matchClass).toBe(REJECTED);
  });
  it("nothing in common is not equivalent", () =>
    expect(matchProduct({ brand: null, model: "rdm", condition: null }, { brand: null, model: "Xpulse", condition: null }).matchClass).toBe(REJECTED));
  it("same kind, different model can be equivalent", () => {
    const a = { brand: "Eiger", model: "Kinabalu", condition: "new", type: "sandal gunung" };
    const b = { brand: "Consina", model: "Bromo", condition: "new", type: "sandal" };
    expect(matchProduct(a, b).matchClass).toBe(EQUIVALENT);
  });
});
