"""Persist the local planning workspace and its WGS84 locations."""

from alembic import op

revision = "0002_planning"
down_revision = "0001_postgis"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        CREATE TABLE planning_workspace (
            singleton boolean PRIMARY KEY CHECK (singleton),
            revision bigint NOT NULL DEFAULT 0 CHECK (revision >= 0)
        )
    """)
    op.execute("INSERT INTO planning_workspace (singleton) VALUES (true)")

    op.execute("""
        CREATE TABLE depots (
            id varchar(64) PRIMARY KEY,
            name varchar(200) NOT NULL,
            location geometry(Point, 4326) NOT NULL,
            source text NOT NULL CHECK (source IN ('manual', 'import', 'synthetic')),
            CHECK (ST_X(location) BETWEEN -180 AND 180 AND ST_Y(location) BETWEEN -90 AND 90)
        )
    """)
    op.execute("""
        CREATE TABLE deliveries (
            id varchar(64) PRIMARY KEY,
            name varchar(200) NOT NULL,
            location geometry(Point, 4326) NOT NULL,
            demand_units integer NOT NULL CHECK (demand_units >= 0),
            service_seconds integer NOT NULL CHECK (service_seconds BETWEEN 0 AND 86400),
            window_start_seconds integer NOT NULL,
            window_end_seconds integer NOT NULL,
            source text NOT NULL CHECK (source IN ('manual', 'import', 'synthetic')),
            deleted boolean NOT NULL DEFAULT false,
            CHECK (ST_X(location) BETWEEN -180 AND 180 AND ST_Y(location) BETWEEN -90 AND 90),
            CHECK (window_start_seconds >= 0 AND window_start_seconds < window_end_seconds
                   AND window_end_seconds <= 86400)
        )
    """)
    op.execute("""
        CREATE TABLE vehicles (
            id varchar(64) PRIMARY KEY,
            name varchar(200) NOT NULL,
            start_depot_id varchar(64) NOT NULL REFERENCES depots (id),
            end_depot_id varchar(64) NOT NULL REFERENCES depots (id),
            capacity_units integer NOT NULL CHECK (capacity_units > 0),
            shift_start_seconds integer NOT NULL,
            shift_end_seconds integer NOT NULL,
            max_work_seconds integer NOT NULL,
            source text NOT NULL CHECK (source IN ('manual', 'import', 'synthetic')),
            CHECK (shift_start_seconds >= 0 AND shift_start_seconds < shift_end_seconds
                   AND shift_end_seconds <= 86400),
            CHECK (max_work_seconds BETWEEN 1 AND shift_end_seconds - shift_start_seconds)
        )
    """)


def downgrade() -> None:
    op.drop_table("vehicles")
    op.drop_table("deliveries")
    op.drop_table("depots")
    op.drop_table("planning_workspace")
