from georoute_api.settings import Settings


def test_postgresql_url_preserves_percent_encoded_database_name(monkeypatch):
    monkeypatch.setenv(
        "GEOROUTE_DATABASE_URL",
        "postgresql://dev%40team:probe%40password@localhost:5432/georoute%20test",
    )

    url = Settings().postgresql_url()

    assert url is not None
    assert url.drivername == "postgresql+psycopg"
    assert url.username == "dev@team"
    assert url.password == "probe@password"
    assert url.database == "georoute test"
