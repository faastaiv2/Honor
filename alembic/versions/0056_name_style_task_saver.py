"""Shop: name styles and Task Savers

Revision ID: 0056
Revises: 0055
"""
import sqlalchemy as sa
from alembic import op

revision = "0056"
down_revision = "0055"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("members") as b:
        b.add_column(sa.Column("name_style", sa.String(16), nullable=False, server_default=""))
    op.create_table(
        "task_saver_uses",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("member_id", sa.String(32), sa.ForeignKey("members.id", ondelete="CASCADE"), nullable=False),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("task", sa.String(40), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_task_saver_uses_member_id", "task_saver_uses", ["member_id"])


def downgrade() -> None:
    op.drop_index("ix_task_saver_uses_member_id", "task_saver_uses")
    op.drop_table("task_saver_uses")
    with op.batch_alter_table("members") as b:
        b.drop_column("name_style")
