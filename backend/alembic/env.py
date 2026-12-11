from alembic import context
from alembic.util import CommandError
from sqlalchemy import create_engine
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.pool import NullPool

from georoute_api.settings import Settings


if context.is_offline_mode():
    context.configure(dialect_name="postgresql")
    with context.begin_transaction():
        context.run_migrations()
else:
    database_url = Settings().postgresql_url()
    if database_url is None:
        raise CommandError("Set GEOROUTE_DATABASE_URL to a valid PostgreSQL URL.")

    try:
        engine = create_engine(database_url, poolclass=NullPool, connect_args={"connect_timeout": 3})
    except (SQLAlchemyError, ValueError):
        raise CommandError("Set GEOROUTE_DATABASE_URL to a valid PostgreSQL URL.") from None

    try:
        with engine.connect() as connection:
            context.configure(connection=connection)
            with context.begin_transaction():
                context.run_migrations()
    except SQLAlchemyError:
        raise CommandError(
            "Database migration failed. Check the connection and PostGIS permissions."
        ) from None
    finally:
        engine.dispose()
