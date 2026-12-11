from io import StringIO
from pathlib import Path

import pytest
from alembic import command
from alembic.config import CommandLine, Config


@pytest.mark.parametrize(
    "query",
    ["port=nonnumeric", "host=2001:db8::1234&host=2001:db8::5678"],
)
def test_online_migration_sanitizes_invalid_connection_options(monkeypatch, capsys, query):
    monkeypatch.setenv("GEOROUTE_DATABASE_URL", f"postgresql://localhost/example?{query}")
    config_path = Path(__file__).parents[1] / "alembic.ini"

    with pytest.raises(SystemExit) as failure:
        CommandLine().main(argv=["-c", str(config_path), "upgrade", "head"])

    output = capsys.readouterr()
    assert failure.value.code != 0
    assert output.out.strip() == "FAILED: Set GEOROUTE_DATABASE_URL to a valid PostgreSQL URL."
    assert output.err == ""


def test_baseline_enables_postgis_in_offline_sql():
    output = StringIO()
    config = Config(Path(__file__).parents[1] / "alembic.ini", output_buffer=output)

    command.upgrade(config, "head", sql=True)

    assert "CREATE EXTENSION IF NOT EXISTS postgis;" in output.getvalue()


def test_baseline_downgrade_preserves_shared_postgis_extension():
    output = StringIO()
    config = Config(Path(__file__).parents[1] / "alembic.ini", output_buffer=output)

    command.downgrade(config, "head:base", sql=True)

    sql = output.getvalue()
    assert "DELETE FROM alembic_version" in sql
    assert "DROP EXTENSION" not in sql.upper()
