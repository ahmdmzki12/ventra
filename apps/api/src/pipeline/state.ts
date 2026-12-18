/** Mission state machine. Only backend code changes status; the frontend never sets it. */
export const S = {
  DRAFT: "draft",
  PLANNING: "planning",
  RUNNING: "running",
  WAITING_FOR_INPUT: "waiting_for_input",
  WAITING_FOR_APPROVAL: "waiting_for_approval",
  VALIDATING: "validating",
  COMPLETED: "completed",
  FAILED: "failed",
  CANCELLED: "cancelled",
} as const;

export type Status = (typeof S)[keyof typeof S];

export const ALLOWED: Record<Status, readonly Status[]> = {
  draft: [S.PLANNING, S.CANCELLED],
  planning: [S.RUNNING, S.WAITING_FOR_INPUT, S.FAILED, S.CANCELLED],
  running: [S.WAITING_FOR_INPUT, S.WAITING_FOR_APPROVAL, S.VALIDATING, S.FAILED, S.CANCELLED],
  waiting_for_input: [S.PLANNING, S.RUNNING, S.FAILED, S.CANCELLED],
  waiting_for_approval: [S.RUNNING, S.FAILED, S.CANCELLED],
  validating: [S.RUNNING, S.COMPLETED, S.FAILED, S.CANCELLED],
  completed: [],
  failed: [],
  cancelled: [],
};

/** Statuses in which a process is (or should be) working on the mission. */
export const ACTIVE: readonly Status[] = [S.PLANNING, S.RUNNING, S.VALIDATING];

export class InvalidTransition extends Error {}

export const isStatus = (v: string): v is Status => v in ALLOWED;

export function transition(current: Status, target: Status): Status {
  if (!ALLOWED[current].includes(target)) throw new InvalidTransition(`${current} -> ${target} is not allowed`);
  return target;
}
