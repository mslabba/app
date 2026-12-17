"""Tournament conduction: matches, checklist templates, notifications

Revision ID: 20261217_0014
Revises: 20261129_0013
Create Date: 2026-12-17

KGRA tournament conduction modules. Match records are document-shaped
(JSONB `data`, identical to the Firestore `tournament_matches`
document) for backend parity, like event_schedules. Notifications are
prepared template records only — status is always "gated", nothing
sends them.
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "20261217_0014"
down_revision: Union[str, None] = "20261129_0013"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "tournament_matches",
        sa.Column("id", sa.String(length=64), nullable=False),
        sa.Column("event_id", sa.String(length=64), nullable=False),
        sa.Column("match_number", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False, server_default="scheduled"),
        sa.Column("data", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["event_id"], ["events.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "event_id", "match_number", name="uq_tournament_matches_event_number"
        ),
    )
    op.create_index(
        "ix_tournament_matches_event_id", "tournament_matches", ["event_id"]
    )

    op.create_table(
        "tournament_checklist_templates",
        sa.Column("id", sa.String(length=64), nullable=False),
        sa.Column("event_id", sa.String(length=64), nullable=False),
        sa.Column("items", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["event_id"], ["events.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "event_id", name="uq_tournament_checklist_templates_event_id"
        ),
    )
    op.create_index(
        "ix_tournament_checklist_templates_event_id",
        "tournament_checklist_templates",
        ["event_id"],
    )

    op.create_table(
        "tournament_notifications",
        sa.Column("id", sa.String(length=64), nullable=False),
        sa.Column("event_id", sa.String(length=64), nullable=False),
        sa.Column("match_id", sa.String(length=64), nullable=True),
        sa.Column("kind", sa.String(length=64), nullable=False),
        sa.Column("data", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["event_id"], ["events.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_tournament_notifications_event_id",
        "tournament_notifications",
        ["event_id"],
    )
    op.create_index(
        "ix_tournament_notifications_match_id",
        "tournament_notifications",
        ["match_id"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_tournament_notifications_match_id",
        table_name="tournament_notifications",
    )
    op.drop_index(
        "ix_tournament_notifications_event_id",
        table_name="tournament_notifications",
    )
    op.drop_table("tournament_notifications")
    op.drop_index(
        "ix_tournament_checklist_templates_event_id",
        table_name="tournament_checklist_templates",
    )
    op.drop_table("tournament_checklist_templates")
    op.drop_index(
        "ix_tournament_matches_event_id", table_name="tournament_matches"
    )
    op.drop_table("tournament_matches")
