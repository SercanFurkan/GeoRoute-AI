"""Store queued work and immutable planning snapshots and results."""

from alembic import op

revision = "0003_runs"
down_revision = "0002_planning"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        CREATE TABLE planning_runs (
            id uuid PRIMARY KEY,
            status text NOT NULL CHECK (status IN ('queued', 'running', 'completed', 'failed')),
            created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
            started_at timestamptz,
            revision bigint NOT NULL CHECK (revision >= 0),
            idempotency_key varchar(128) UNIQUE,
            request jsonb NOT NULL,
            snapshot jsonb NOT NULL,
            data_date date,
            matrix jsonb,
            result jsonb,
            error jsonb,
            CHECK ((status = 'completed') = (result IS NOT NULL AND matrix IS NOT NULL)),
            CHECK ((status = 'failed') = (error IS NOT NULL))
        )
    """)
    op.execute("CREATE INDEX planning_runs_history ON planning_runs (created_at DESC, id DESC)")
    op.execute("""
        CREATE INDEX planning_runs_queue ON planning_runs (created_at, id) WHERE status = 'queued'
    """)


def downgrade() -> None:
    op.drop_table("planning_runs")
