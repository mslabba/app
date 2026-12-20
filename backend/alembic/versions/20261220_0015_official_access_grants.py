"""Official access grants: private link + PIN per official

Revision ID: 20261220_0015
Revises: 20261217_0014
Create Date: 2026-12-20

One grant per official assignment (one match, one role). Document-
shaped (JSONB `data`, identical to the Firestore
`tournament_official_access_grants` document) for backend parity.
Only hashes are stored — never a plaintext link token or PIN.
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "20261220_0015"
down_revision: Union[str, None] = "20261217_0014"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "tournament_official_access_grants",
        sa.Column("id", sa.String(length=64), nullable=False),
        sa.Column("event_id", sa.String(length=64), nullable=False),
        sa.Column("match_id", sa.String(length=64), nullable=False),
        sa.Column("role", sa.String(length=32), nullable=False),
        sa.Column("token_hash", sa.String(length=64), nullable=False),
        sa.Column("data", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["event_id"], ["events.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "token_hash", name="uq_tournament_official_access_token_hash"
        ),
    )
    op.create_index(
        "ix_tournament_official_access_event_id",
        "tournament_official_access_grants",
        ["event_id"],
    )
    op.create_index(
        "ix_tournament_official_access_match_id",
        "tournament_official_access_grants",
        ["match_id"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_tournament_official_access_match_id",
        table_name="tournament_official_access_grants",
    )
    op.drop_index(
        "ix_tournament_official_access_event_id",
        table_name="tournament_official_access_grants",
    )
    op.drop_table("tournament_official_access_grants")
