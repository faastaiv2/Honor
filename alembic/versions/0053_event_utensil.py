"""Art events: what to make it with (the utensil)

Revision ID: 0053
Revises: 0052
"""
import sqlalchemy as sa
from alembic import op

revision = "0053"
down_revision = "0052"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("events") as b:
        b.add_column(sa.Column("utensil", sa.String(120), nullable=False, server_default=""))


def downgrade() -> None:
    with op.batch_alter_table("events") as b:
        b.drop_column("utensil")
