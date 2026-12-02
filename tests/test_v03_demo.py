from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.database import Base, build_engine
from app.models import Evaluation, Task, User
from examples.seed_v03 import seed


def test_explicit_synthetic_seed_is_idempotent_and_uses_real_scores(tmp_path):
    engine = build_engine(f"sqlite:///{tmp_path / 'demo.db'}")
    Base.metadata.create_all(engine)
    try:
        with Session(engine) as db:
            actor = User(
                email="synthetic@example.com",
                password_hash="not-a-login-credential",
                role="admin",
                is_active=True,
            )
            db.add(actor)
            db.commit()
            seed(db, actor)
            assert db.scalar(select(func.count()).select_from(Task)) == 10
            scores = sorted(db.scalars(select(Evaluation.score)).all())
            assert scores == [0, 0, 40, 40, 100, 100]
            seed(db, actor)
            assert db.scalar(select(func.count()).select_from(Task)) == 10
            assert db.scalar(select(func.count()).select_from(Evaluation)) == 6
    finally:
        engine.dispose()
