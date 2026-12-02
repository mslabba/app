"""Player-card template config on events (issue #92)

Revision ID: 20261129_0012
Revises: 20261129_0011
Create Date: 2026-11-29

- events.player_card_config (nullable JSONB): the organiser's
  field-visibility toggles for the player card (serial, category
  badge, name, role, the four stats, base price, current bid, header /
  league badge, photo). NULL = never configured; the frontend treats
  that as "show every field". One config drives both the LED-wall
  card and the player-card PDF export.
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB


revision: str = "20261129_0012"
down_revision: Union[str, None] = "20261129_0011"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "events",
        sa.Column("player_card_config", JSONB(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("events", "player_card_config")
