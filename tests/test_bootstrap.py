import runpy

import pytest
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from app import bootstrap, database
from app.database import Base, build_engine
from app.models import BootstrapState, User
from app.security import verify_password

PASSWORD = "SecurePassword123!"


@pytest.fixture
def db(tmp_path):
    engine = build_engine(f"sqlite:///{tmp_path / 'bootstrap.db'}")
    Base.metadata.create_all(engine)

    try:
        with Session(engine, expire_on_commit=False) as session:
            yield session
    finally:
        engine.dispose()


def test_create_first_admin(db):
    user = bootstrap.bootstrap(db, "admin@example.com", PASSWORD)

    assert user.id is not None
    assert user.email == "admin@example.com"
    assert user.role == "admin"
    assert user.is_active is True
    assert user.password_hash != PASSWORD
    assert verify_password(user.password_hash, PASSWORD)
    assert db.get(BootstrapState, 1) is not None


def test_bootstrap_normalizes_email(db):
    user = bootstrap.bootstrap(db, "ADMIN@EXAMPLE.COM", PASSWORD)

    assert user.email == "admin@example.com"


def test_second_admin_bootstrap_rejected(db):
    bootstrap.bootstrap(db, "admin@example.com", PASSWORD)

    with pytest.raises(ValueError, match="admin already exists"):
        bootstrap.bootstrap(db, "second@example.com", PASSWORD)

    users = db.scalars(select(User)).all()

    assert len(users) == 1
    assert users[0].role == "admin"


def test_existing_viewer_is_not_promoted(db):
    viewer = User(
        email="viewer@example.com",
        password_hash="unused-test-hash",
        role="viewer",
        is_active=True,
    )
    db.add(viewer)
    db.commit()

    with pytest.raises(ValueError, match="never promotes"):
        bootstrap.bootstrap(db, "viewer@example.com", PASSWORD)

    db.refresh(viewer)

    assert viewer.role == "viewer"
    assert db.get(BootstrapState, 1) is None
    assert len(db.scalars(select(User)).all()) == 1


def test_bootstrap_singleton_guard(db):
    db.add(BootstrapState(id=1))
    db.commit()

    with pytest.raises(ValueError, match="already completed"):
        bootstrap.bootstrap(db, "admin@example.com", PASSWORD)

    assert db.scalars(select(User)).all() == []
    assert db.get(BootstrapState, 1) is not None


def test_existing_admin_blocks_bootstrap(db):
    db.add(
        User(
            email="existing@example.com",
            password_hash="unused-test-hash",
            role="admin",
            is_active=True,
        )
    )
    db.commit()

    with pytest.raises(ValueError, match="admin already exists"):
        bootstrap.bootstrap(db, "newadmin@example.com", PASSWORD)

    assert len(db.scalars(select(User)).all()) == 1


@pytest.mark.parametrize(
    "email,password",
    [
        ("invalid-email", PASSWORD),
        ("admin@example.com", "short"),
        ("admin@example.com", "x" * 129),
    ],
)
def test_invalid_bootstrap_credentials(db, email, password):
    with pytest.raises(ValidationError):
        bootstrap.bootstrap(db, email, password)

    assert db.scalars(select(User)).all() == []
    assert db.get(BootstrapState, 1) is None


def test_bootstrap_after_failed_attempt(db):
    db.add(
        User(
            email="viewer@example.com",
            password_hash="unused-test-hash",
            role="viewer",
            is_active=True,
        )
    )
    db.commit()

    with pytest.raises(ValueError):
        bootstrap.bootstrap(db, "viewer@example.com", PASSWORD)

    admin = bootstrap.bootstrap(db, "admin@example.com", PASSWORD)

    assert admin.role == "admin"
    assert len(db.scalars(select(User)).all()) == 2


def test_bootstrap_cli(db, monkeypatch, capsys):
    factory = sessionmaker(
        bind=db.get_bind(),
        expire_on_commit=False,
    )

    monkeypatch.setattr(bootstrap, "SessionLocal", factory)
    monkeypatch.setattr("builtins.input", lambda prompt: "cli@example.com")
    monkeypatch.setattr(bootstrap, "getpass", lambda prompt: PASSWORD)

    bootstrap.main()

    assert "First administrator created." in capsys.readouterr().out

    user = db.scalar(select(User).where(User.email == "cli@example.com"))

    assert user is not None
    assert user.role == "admin"
    assert verify_password(user.password_hash, PASSWORD)


def test_bootstrap_module_entrypoint(db, monkeypatch, capsys):
    factory = sessionmaker(
        bind=db.get_bind(),
        expire_on_commit=False,
    )

    monkeypatch.setattr(database, "SessionLocal", factory)
    monkeypatch.setattr("builtins.input", lambda prompt: "module@example.com")
    monkeypatch.setattr("getpass.getpass", lambda prompt: PASSWORD)

    runpy.run_module("app.bootstrap", run_name="__main__")

    assert "First administrator created." in capsys.readouterr().out

    user = db.scalar(select(User).where(User.email == "module@example.com"))

    assert user is not None
    assert user.role == "admin"
