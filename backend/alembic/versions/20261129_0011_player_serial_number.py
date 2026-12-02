"""Stored player serial numbers (issue #91)

Revision ID: 20261129_0011
Revises: 20261123_0010
Create Date: 2026-11-29

- players.serial_number (nullable int): unique per event, assigned at
  approval starting from the event's serial_starting_number. NULL for
  players created before the backfill ran.
- events.serial_starting_number (int, NOT NULL, default 1): first
  number assigned in the event, configurable by the organiser.
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "20261129_0011"
down_revision: Union[str, None] = "20261123_0010"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "players",
        sa.Column("serial_number", sa.Integer(), nullable=True),
    )
    op.create_unique_constraint(
        "uq_players_event_serial",
        "players",
        ["event_id", "serial_number"],
    )
    op.add_column(
        "events",
        sa.Column(
            "serial_starting_number",
            sa.Integer(),
            nullable=False,
            server_default="1",
        ),
    )


def downgrade() -> None:
    op.drop_column("events", "serial_starting_number")
    op.drop_constraint(
        "uq_players_event_serial", "players", type_="unique"
    )
    op.drop_column("players", "serial_number")
