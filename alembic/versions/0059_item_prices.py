"""Item prices set by the admin

Revision ID: 0059
Revises: 0058
"""
import sqlalchemy as sa
from alembic import op

revision = "0059"
down_revision = "0058"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table("item_prices", sa.Column("key", sa.String(60), primary_key=True), sa.Column("price", sa.Integer(), nullable=False))


def downgrade() -> None:
    op.drop_table("item_prices")
