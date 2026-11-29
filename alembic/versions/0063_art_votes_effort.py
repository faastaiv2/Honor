"""Art tournaments: Effort badge, finalists and the family vote

Revision ID: 0063
Revises: 0062
"""
import sqlalchemy as sa
from alembic import op

revision = "0063"
down_revision = "0062"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("events") as b:
        b.add_column(sa.Column("finalists", sa.JSON(), nullable=False, server_default="[]"))
        b.add_column(sa.Column("vote_open", sa.Boolean(), nullable=False, server_default=sa.false()))
    with op.batch_alter_table("event_entries") as b:
        b.add_column(sa.Column("effort_gems", sa.Integer(), nullable=False, server_default="0"))
    op.create_table(
        "event_votes",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("event_day", sa.Date(), nullable=False),
        sa.Column("voter_id", sa.String(32), sa.ForeignKey("members.id", ondelete="CASCADE"), nullable=False),
        sa.Column("ranking", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("event_day", "voter_id", name="uq_event_voter"),
    )
    op.create_index("ix_event_votes_event_day", "event_votes", ["event_day"])


def downgrade() -> None:
    op.drop_index("ix_event_votes_event_day", "event_votes")
    op.drop_table("event_votes")
    with op.batch_alter_table("event_entries") as b:
        b.drop_column("effort_gems")
    with op.batch_alter_table("events") as b:
        b.drop_column("vote_open")
        b.drop_column("finalists")
