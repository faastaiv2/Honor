"""Sound sections in tenths of a second (short sounds like thunder need it)

Revision ID: 0071
Revises: 0070
"""
import sqlalchemy as sa
from alembic import op

revision = "0071"
down_revision = "0070"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("media") as b:
        b.alter_column("start", type_=sa.Float(), existing_type=sa.Integer(), existing_nullable=False)
        b.alter_column("end", type_=sa.Float(), existing_type=sa.Integer(), existing_nullable=False)


def downgrade() -> None:
    with op.batch_alter_table("media") as b:
        b.alter_column("start", type_=sa.Integer(), existing_type=sa.Float(), existing_nullable=False, postgresql_using="round(start)::integer")
        b.alter_column("end", type_=sa.Integer(), existing_type=sa.Float(), existing_nullable=False, postgresql_using="round(\"end\")::integer")
