import pytest
from ventra_api.mission_state import ALLOWED, InvalidTransition, S, transition


def test_happy_path():
    s = S.DRAFT
    for nxt in (S.PLANNING, S.RUNNING, S.VALIDATING, S.COMPLETED):
        s = transition(s, nxt)
    assert s == S.COMPLETED


@pytest.mark.parametrize("terminal", [S.COMPLETED, S.FAILED, S.CANCELLED])
def test_terminal_states_have_no_exit(terminal):
    assert ALLOWED[terminal] == set()
    with pytest.raises(InvalidTransition):
        transition(terminal, S.RUNNING)


def test_cannot_skip_validation():
    with pytest.raises(InvalidTransition):
        transition(S.RUNNING, S.COMPLETED)


def test_waiting_for_input_can_resume():
    assert transition(S.WAITING_FOR_INPUT, S.RUNNING) == S.RUNNING
