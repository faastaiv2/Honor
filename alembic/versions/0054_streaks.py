"""Streak milestones (with a chest each) and rank-up posts

Revision ID: 0054
Revises: 0053
"""
import sqlalchemy as sa
from alembic import op

revision = "0054"
down_revision = "0053"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("members") as b:
        b.add_column(sa.Column("posted_rank", sa.String(16), nullable=False, server_default=""))
    op.create_table(
        "streak_milestones",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("member_id", sa.String(32), sa.ForeignKey("members.id", ondelete="CASCADE"), nullable=False),
        sa.Column("days", sa.Integer(), nullable=False),
        sa.Column("run_start", sa.Date(), nullable=False),
        sa.Column("reached_on", sa.Date(), nullable=False),
        sa.Column("gems", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("claimed", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("member_id", "days", "run_start", name="uq_streak_milestone"),
    )
    op.create_index("ix_streak_milestones_member_id", "streak_milestones", ["member_id"])


def downgrade() -> None:
    op.drop_index("ix_streak_milestones_member_id", "streak_milestones")
    op.drop_table("streak_milestones")
    with op.batch_alter_table("members") as b:
        b.drop_column("posted_rank")
