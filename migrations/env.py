from alembic import context

from app import models  # noqa: F401
from app.config import settings
from app.database import Base, build_engine

target_metadata = Base.metadata


def offline():
    context.configure(
        url=settings.database_url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
    )
    with context.begin_transaction():
        context.run_migrations()


def online():
    engine = build_engine(settings.database_url)

    try:
        with engine.connect() as connection:
            is_sqlite = connection.dialect.name == "sqlite"

            if is_sqlite:
                connection.exec_driver_sql("PRAGMA foreign_keys=OFF")
                connection.commit()

                try:
                    connection.exec_driver_sql("BEGIN")

                    context.configure(
                        connection=connection,
                        target_metadata=target_metadata,
                        render_as_batch=True,
                        transactional_ddl=True,
                    )

                    with context.begin_transaction():
                        context.run_migrations()

                    violations = connection.exec_driver_sql("PRAGMA foreign_key_check").fetchall()

                    if violations:
                        raise RuntimeError(
                            f"Migration introduced foreign key violations: {violations}"
                        )

                    connection.commit()

                except BaseException:
                    connection.rollback()
                    raise

                finally:
                    connection.exec_driver_sql("PRAGMA foreign_keys=ON")
                    connection.commit()

            else:
                context.configure(
                    connection=connection,
                    target_metadata=target_metadata,
                    render_as_batch=False,
                )

                with context.begin_transaction():
                    context.run_migrations()

    finally:
        engine.dispose()


if context.is_offline_mode():
    offline()
else:
    online()
