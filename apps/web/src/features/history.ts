import type { Mission } from "../api/types";

export const HISTORY_PAGE_SIZE = 4;

export function filterMissionHistory(
  list: Mission[],
  query: string,
  status = "",
  searchText: (mission: Mission) => string = (m) => [m.id, m.type, m.status, m.input?.title, m.input?.manual?.product, m.input?.description, m.input?.url].filter(Boolean).join(" "),
): Mission[] {
  const q = query.trim().toLocaleLowerCase();
  return list.filter((m) => (!status || m.status === status) && (!q || searchText(m).toLocaleLowerCase().includes(q)));
}

export function pageMissionHistory(list: Mission[], page: number): { missions: Mission[]; page: number; pages: number } {
  const pages = Math.max(1, Math.ceil(list.length / HISTORY_PAGE_SIZE));
  const current = Math.min(Math.max(1, page), pages);
  const start = (current - 1) * HISTORY_PAGE_SIZE;
  return { missions: list.slice(start, start + HISTORY_PAGE_SIZE), page: current, pages };
}
