"""Post every rank change

Revision ID: 0061
Revises: 0060
"""
import sqlalchemy as sa
from alembic import op

revision = "0061"
down_revision = "0060"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("members") as b:
        b.add_column(sa.Column("shown_rank", sa.String(16), nullable=False, server_default=""))


def downgrade() -> None:
    with op.batch_alter_table("members") as b:
        b.drop_column("shown_rank")
