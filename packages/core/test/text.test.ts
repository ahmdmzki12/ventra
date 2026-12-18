import { describe, expect, it } from "vitest";
import { D, focusText, idrPriceWindow, parseCount, parseMoney, parseRating, priceWindow, textNear, textPresent } from "../src/index.js";

describe("text parsers", () => {
  it("parseMoney and priceWindow", () => {
    expect(parseMoney("Rp 12.999.000")!.equals(12_999_000)).toBe(true);
    expect(parseMoney("12,5")!.equals(12.5)).toBe(true);
    expect(parseMoney("11.400.000")!.equals(11_400_000)).toBe(true);
    expect(parseMoney(null)).toBeNull();
    expect(parseMoney("abc")).toBeNull();
    expect(priceWindow(D(50000), "casing Rp 50.000 di toko")).not.toBeNull();
    expect(priceWindow(D(50001), "casing Rp 50.000 di toko")).toBeNull(); // price must literally appear
  });
  it("idrPriceWindow only accepts rupiah", () => {
    expect(idrPriceWindow(D(1_250_000), "harga Rp 1.250.000 hari ini")).not.toBeNull();
    expect(idrPriceWindow(D(1_250_000), "harga 1.250.000 rupiah")).not.toBeNull();
    expect(idrPriceWindow(D(1799), "price £1,799 in the UK")).toBeNull();
  });
  it("parseCount and parseRating", () => {
    expect(parseCount("10RB+ terjual")).toBe(10000);
    expect(parseCount("1,2rb")).toBe(1200);
    expect(parseCount("5 jt")).toBe(5_000_000);
    expect(parseCount("1.234 ulasan")).toBe(1234);
    expect(parseCount("terjual 87")).toBe(87);
    expect(parseCount("tidak ada")).toBeNull();
    expect(parseCount(null)).toBeNull();
    expect(parseRating("4,9")!.equals(4.9)).toBe(true);
    expect(parseRating("4.8/5")!.equals(4.8)).toBe(true);
    expect(parseRating("7")).toBeNull();
    expect(parseRating("")).toBeNull();
  });
  it("textPresent requires the text in the source", () => {
    const page = "Toko ABC  ·  Rating 4.9 (1,2rb penilaian) · 10RB+ terjual";
    expect(textPresent("10rb+ terjual", page) && textPresent("4.9", page)).toBe(true);
    expect(textPresent("4.7", page)).toBe(false);
    expect(textPresent("", page)).toBe(false);
    expect(textPresent("x".repeat(200), "x".repeat(300))).toBe(false);
  });
  it("whole-word matching and the store block", () => {
    expect(textPresent("Mall", "Choose a small size")).toBe(false);
    expect(textPresent("Mall", "Gundala Phone Mall 4.9")).toBe(true);
    expect(textNear("Mall", "Gundala Phone", "Gundala Phone Mall Follow 4.9(9 rb)")).toBe(true);
    expect(textNear("Mall", "Gundala Phone", "Daftar Mall " + "x ".repeat(400) + "Gundala Phone Follow 4.9")).toBe(false);
    const long = "menu ".repeat(2000) + "Rp18.132.000 harga " + "spesifikasi ".repeat(500) + "Gundala Phone Follow 4.9(9 rb) 190 total barang";
    const f = focusText(long, 2600);
    expect(f).toContain("Rp18.132.000");
    expect(f).toContain("4.9(9 rb)");
    expect(f.length).toBeLessThanOrEqual(2600);
  });
});
