"""Mission state machine. Only backend code changes status; the frontend never sets it."""
from enum import Enum


class S(str, Enum):
    DRAFT = "draft"
    PLANNING = "planning"
    RUNNING = "running"
    WAITING_FOR_INPUT = "waiting_for_input"
    WAITING_FOR_APPROVAL = "waiting_for_approval"
    VALIDATING = "validating"
    COMPLETED = "completed"
    FAILED = "failed"
    CANCELLED = "cancelled"


ALLOWED = {
    S.DRAFT: {S.PLANNING, S.CANCELLED},
    S.PLANNING: {S.RUNNING, S.WAITING_FOR_INPUT, S.FAILED, S.CANCELLED},
    S.RUNNING: {S.WAITING_FOR_INPUT, S.WAITING_FOR_APPROVAL, S.VALIDATING, S.FAILED, S.CANCELLED},
    S.WAITING_FOR_INPUT: {S.PLANNING, S.RUNNING, S.FAILED, S.CANCELLED},
    S.WAITING_FOR_APPROVAL: {S.RUNNING, S.FAILED, S.CANCELLED},
    S.VALIDATING: {S.RUNNING, S.COMPLETED, S.FAILED, S.CANCELLED},
    S.COMPLETED: set(), S.FAILED: set(), S.CANCELLED: set(),
}


class InvalidTransition(Exception):
    pass


def transition(current: S, target: S) -> S:
    if target not in ALLOWED[current]:
        raise InvalidTransition(f"{current.value} -> {target.value} is not allowed")
    return target
