from urllib.parse import unquote

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy.engine import URL, make_url
from sqlalchemy.exc import ArgumentError


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="GEOROUTE_")

    database_url: SecretStr | None = None

    def postgresql_url(self) -> URL | None:
        if self.database_url is None:
            return None

        try:
            url = make_url(self.database_url.get_secret_value().strip())
        except (ArgumentError, ValueError):
            return None

        if url.drivername not in ("postgresql", "postgresql+psycopg"):
            return None
        # SQLAlchemy decodes credentials but leaves the database path encoded.
        database = unquote(url.database) if url.database is not None else None
        return url.set(drivername="postgresql+psycopg", database=database)
