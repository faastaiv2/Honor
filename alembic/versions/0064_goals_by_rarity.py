"""Goals: one picture per rarity, and the goal picker

Revision ID: 0064
Revises: 0063
"""
import sqlalchemy as sa
from alembic import op

revision = "0064"
down_revision = "0063"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("members") as b:
        b.add_column(sa.Column("goals", sa.JSON(), nullable=False, server_default="{}"))
        b.add_column(sa.Column("goal_pick", sa.Boolean(), nullable=False, server_default=sa.false()))


def downgrade() -> None:
    with op.batch_alter_table("members") as b:
        b.drop_column("goal_pick")
        b.drop_column("goals")
