"""What the member did for a task (Assistance asks)

Revision ID: 0069
Revises: 0068
"""
import sqlalchemy as sa
from alembic import op

revision = "0069"
down_revision = "0068"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("day_logs") as b:
        b.add_column(sa.Column("task_notes", sa.JSON(), nullable=False, server_default="{}"))


def downgrade() -> None:
    with op.batch_alter_table("day_logs") as b:
        b.drop_column("task_notes")
