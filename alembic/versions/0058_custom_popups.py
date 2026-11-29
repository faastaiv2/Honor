"""Custom pop-ups

Revision ID: 0058
Revises: 0057
"""
import sqlalchemy as sa
from alembic import op

revision = "0058"
down_revision = "0057"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "custom_popups",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("emoji", sa.String(16), nullable=False, server_default="📣"),
        sa.Column("title", sa.String(120), nullable=False),
        sa.Column("body", sa.Text(), nullable=False, server_default=""),
        sa.Column("button", sa.String(40), nullable=False, server_default=""),
        sa.Column("link", sa.String(80), nullable=False, server_default=""),
        sa.Column("style", sa.String(16), nullable=False, server_default="sky"),
        sa.Column("confetti", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("to", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("seen", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("custom_popups")
