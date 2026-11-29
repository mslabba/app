"""Display-board template on events (issue #95)

Revision ID: 20261129_0011
Revises: 20261123_0010
Create Date: 2026-11-29
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "20261129_0011"
down_revision: Union[str, None] = "20261123_0010"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Existing events keep the shipped look: server_default midnight.
    op.add_column(
        "events",
        sa.Column("board_theme", sa.String(length=32), nullable=False, server_default="midnight"),
    )


def downgrade() -> None:
    op.drop_column("events", "board_theme")
