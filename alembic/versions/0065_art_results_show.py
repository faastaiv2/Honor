"""Art tournaments: the results show for everyone

Revision ID: 0065
Revises: 0064
"""
import sqlalchemy as sa
from alembic import op

revision = "0065"
down_revision = "0064"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("events") as b:
        b.add_column(sa.Column("results_ready", sa.Boolean(), nullable=False, server_default=sa.false()))
        b.add_column(sa.Column("results_seen", sa.JSON(), nullable=False, server_default="[]"))


def downgrade() -> None:
    with op.batch_alter_table("events") as b:
        b.drop_column("results_seen")
        b.drop_column("results_ready")
