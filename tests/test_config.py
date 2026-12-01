import pytest
from pydantic import ValidationError

from app.config import Settings

SECRET = "a" * 48


def make_settings(**overrides):
    values = {
        "environment": "test",
        "database_url": "sqlite:///:memory:",
        "jwt_secret": SECRET,
        "cors_origins": [],
        "ai_enabled": False,
        "ai_provider": "openai",
        "ai_allow_external": False,
        "ai_api_key": None,
        "ai_base_url": "https://api.openai.com/v1",
    }
    values.update(overrides)
    return Settings(_env_file=None, **values)


def production_settings(**overrides):
    values = {
        "environment": "production",
        "database_url": "postgresql+psycopg://user:pass@localhost/test",
        "cors_origins": ["https://example.com"],
    }
    values.update(overrides)
    return make_settings(**values)


def test_valid_test_configuration():
    config = make_settings()

    assert config.environment == "test"
    assert config.ai_enabled is False


def test_short_jwt_secret_rejected():
    with pytest.raises(ValidationError, match="JWT_SECRET"):
        make_settings(jwt_secret="short-secret")


def test_wildcard_cors_rejected():
    with pytest.raises(ValidationError, match="explicit CORS"):
        make_settings(cors_origins=["*"])


def test_valid_production_configuration():
    config = production_settings()

    assert config.environment == "production"
    assert config.database_url.startswith("postgresql+psycopg://")


def test_production_requires_explicit_secret(monkeypatch):
    monkeypatch.delenv("JWT_SECRET", raising=False)

    with pytest.raises(ValidationError, match="explicit JWT_SECRET"):
        Settings(
            _env_file=None,
            environment="production",
            database_url="postgresql+psycopg://user:pass@localhost/test",
            cors_origins=[],
            ai_enabled=False,
        )


def test_production_rejects_sqlite():
    with pytest.raises(ValidationError, match="requires PostgreSQL"):
        production_settings(database_url="sqlite:///:memory:")


def test_production_requires_https_cors():
    with pytest.raises(ValidationError, match="HTTPS"):
        production_settings(cors_origins=["http://example.com"])


def test_production_rejects_mock_ai():
    with pytest.raises(ValidationError, match="Mock AI"):
        production_settings(
            ai_enabled=True,
            ai_provider="mock",
        )


def test_mock_ai_allowed_in_test():
    config = make_settings(
        ai_enabled=True,
        ai_provider="mock",
    )

    assert config.ai_enabled is True
    assert config.ai_provider == "mock"


def test_external_ai_requires_opt_in():
    with pytest.raises(ValidationError, match="opt-in"):
        make_settings(
            ai_enabled=True,
            ai_allow_external=False,
            ai_api_key="fake-test-key",
        )


def test_external_ai_requires_api_key():
    with pytest.raises(ValidationError, match="API key"):
        make_settings(
            ai_enabled=True,
            ai_allow_external=True,
            ai_api_key=None,
        )


def test_external_ai_requires_https():
    with pytest.raises(ValidationError, match="HTTPS"):
        make_settings(
            ai_enabled=True,
            ai_allow_external=True,
            ai_api_key="fake-test-key",
            ai_base_url="http://example.com/v1",
        )


def test_valid_external_ai_configuration():
    config = make_settings(
        ai_enabled=True,
        ai_allow_external=True,
        ai_api_key="fake-test-key",
    )

    assert config.ai_enabled is True
    assert config.ai_allow_external is True
    assert config.ai_api_key.get_secret_value() == "fake-test-key"


@pytest.mark.parametrize(
    "overrides",
    [
        {"token_minutes": 0},
        {"token_minutes": 121},
        {"auth_rate_limit": 0},
        {"auth_rate_limit": 1001},
        {"max_request_bytes": 1023},
        {"max_request_bytes": 1048577},
        {"ai_timeout_seconds": 0},
        {"ai_timeout_seconds": 61},
        {"ai_retries": -1},
        {"ai_retries": 3},
        {"ai_provider": "unknown"},
        {"environment": "unknown"},
    ],
)
def test_invalid_configuration_values(overrides):
    with pytest.raises(ValidationError):
        make_settings(**overrides)
