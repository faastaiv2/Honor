"""A member's gem goal

Revision ID: 0062
Revises: 0061
"""
import sqlalchemy as sa
from alembic import op

revision = "0062"
down_revision = "0061"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("members") as b:
        b.add_column(sa.Column("goal", sa.String(60), nullable=False, server_default=""))


def downgrade() -> None:
    with op.batch_alter_table("members") as b:
        b.drop_column("goal")
