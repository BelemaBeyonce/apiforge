"""Versioned evaluation configuration, nullable infrastructure score, revocable sessions.

Existing scores, snapshots, accounts and grants are preserved. Downgrade refuses to
silently discard v0.3 configuration/results. Sessions are ephemeral; downgrade invalidates all refresh credentials.
"""

import sqlalchemy as sa
from alembic import op

revision = "0003_v03"
down_revision = "5beb88141925"
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table("tasks") as batch:
        batch.add_column(sa.Column("evaluation_mode", sa.String(20), nullable=True))
        batch.add_column(sa.Column("functional_assessment", sa.JSON(), nullable=True))
        batch.create_check_constraint(
            "ck_task_evaluation_mode",
            "evaluation_mode IS NULL OR evaluation_mode IN ('text','static','functional','hybrid')",
        )
    with op.batch_alter_table("evaluations") as batch:
        batch.alter_column("score", existing_type=sa.Float(), nullable=True)
        batch.add_column(sa.Column("test_results", sa.JSON(), nullable=False, server_default="[]"))
        batch.add_column(
            sa.Column("score_breakdown", sa.JSON(), nullable=False, server_default="{}")
        )
    op.create_table(
        "session_families",
        sa.CheckConstraint("token_version >= 1", name="ck_session_version"),
        sa.CheckConstraint("length(csrf_hash) = 64", name="ck_session_csrf_hash"),
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("token_version", sa.Integer(), nullable=False),
        sa.Column("csrf_hash", sa.String(64), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoked", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_session_families_user_id", "session_families", ["user_id"])
    op.create_index("ix_session_families_expires_at", "session_families", ["expires_at"])
    op.create_table(
        "refresh_credentials",
        sa.CheckConstraint("length(token_hash) = 64", name="ck_refresh_hash"),
        sa.Column("token_hash", sa.String(64), primary_key=True),
        sa.Column(
            "family_id",
            sa.String(36),
            sa.ForeignKey("session_families.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("used_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_refresh_credentials_family_id", "refresh_credentials", ["family_id"])


def downgrade():
    db = op.get_bind()
    if db.scalar(
        sa.text(
            "SELECT count(*) FROM tasks WHERE functional_assessment IS NOT NULL OR evaluation_mode IS NOT NULL"
        )
    ) or db.scalar(sa.text("SELECT count(*) FROM evaluations WHERE score IS NULL")):
        raise RuntimeError(
            "v0.3 data exists; export/review retention before an irreversible downgrade"
        )
    op.drop_table("refresh_credentials")
    op.drop_table("session_families")
    with op.batch_alter_table("evaluations") as batch:
        batch.drop_column("score_breakdown")
        batch.drop_column("test_results")
        batch.alter_column("score", existing_type=sa.Float(), nullable=False)
    with op.batch_alter_table("tasks") as batch:
        batch.drop_constraint("ck_task_evaluation_mode", type_="check")
        batch.drop_column("functional_assessment")
        batch.drop_column("evaluation_mode")
