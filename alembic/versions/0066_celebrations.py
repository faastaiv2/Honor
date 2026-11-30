"""Eid / Ramadan night shows

Revision ID: 0066
Revises: 0065
"""
import sqlalchemy as sa
from alembic import op

revision = "0066"
down_revision = "0065"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "celebrations",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("kind", sa.String(16), nullable=False, server_default="eid_fitr"),
        sa.Column("message", sa.String(200), nullable=False, server_default=""),
        sa.Column("gems", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("to", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("seen", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("celebrations")
