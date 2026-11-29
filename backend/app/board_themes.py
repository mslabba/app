"""Display-board themes (issue #95).

The organizer picks one template per event on the display-board settings
page; the choice is stored on the Event record (``board_theme``) and read by
both boards (``/display/:eventId`` and the public ``/live/:token/player``
board, via ``app.public_live._public_event``).

Stdlib-only so the pure-unit suite can import it without the app stack.
Read paths are lenient: anything unknown/missing falls back to ``midnight``
(the look the boards shipped with). The write endpoint in ``server.py`` is
strict instead — it 400s on an unknown id rather than silently coercing.
"""

from __future__ import annotations

BOARD_THEME_IDS = ("midnight", "emerald", "royal")
DEFAULT_BOARD_THEME = "midnight"


def normalize_board_theme(value) -> str:
    """Return a known theme id, defaulting to ``midnight`` for anything else."""
    if isinstance(value, str):
        cleaned = value.strip().lower()
        if cleaned in BOARD_THEME_IDS:
            return cleaned
    return DEFAULT_BOARD_THEME
