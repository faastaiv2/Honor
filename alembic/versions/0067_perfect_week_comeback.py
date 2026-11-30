"""Perfect week and comeback shows

Revision ID: 0067
Revises: 0066
"""
import sqlalchemy as sa
from alembic import op

revision = "0067"
down_revision = "0066"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("members") as b:
        b.add_column(sa.Column("perfect_seen", sa.JSON(), nullable=False, server_default="[]"))
        b.add_column(sa.Column("comeback", sa.Boolean(), nullable=False, server_default=sa.false()))


def downgrade() -> None:
    with op.batch_alter_table("members") as b:
        b.drop_column("comeback")
        b.drop_column("perfect_seen")
