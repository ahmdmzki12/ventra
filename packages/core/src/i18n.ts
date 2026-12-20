/**
 * Language of the sentences core writes for people (comparison reasons, review findings). Core stays pure: the app
 * plugs in where the current language comes from (setLangSource), and without it everything is Indonesian.
 */
export type CoreLang = "id" | "en";

let source: () => CoreLang = () => "id";

export function setLangSource(f: () => CoreLang): void {
  source = f;
}

/** tx(indonesian, english) for the current language. */
export const tx = <T>(id: T, en: T): T => (source() === "en" ? en : id);
