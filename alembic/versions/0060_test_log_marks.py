"""Posted / dismissed answers in What they chose

Revision ID: 0060
Revises: 0059
"""
import sqlalchemy as sa
from alembic import op

revision = "0060"
down_revision = "0059"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table("test_log_marks", sa.Column("key", sa.String(60), primary_key=True), sa.Column("state", sa.String(10), nullable=False))


def downgrade() -> None:
    op.drop_table("test_log_marks")
