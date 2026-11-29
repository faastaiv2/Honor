"""Art events: send everyone a "new event" pop-up; Friends quest: who has seen the pairing show

Revision ID: 0055
Revises: 0054
"""
import sqlalchemy as sa
from alembic import op

revision = "0055"
down_revision = "0054"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("events") as b:
        b.add_column(sa.Column("announced", sa.Boolean(), nullable=False, server_default=sa.false()))
        b.add_column(sa.Column("announce_seen", sa.JSON(), nullable=True))
    with op.batch_alter_table("friend_teams") as b:
        b.add_column(sa.Column("intro_seen", sa.JSON(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("friend_teams") as b:
        b.drop_column("intro_seen")
    with op.batch_alter_table("events") as b:
        b.drop_column("announce_seen")
        b.drop_column("announced")
