"""Export the live application contract without connecting to or mutating a database."""

import json
from pathlib import Path

from app.main import app


def main():
    root = Path(__file__).resolve().parents[1]
    schema = json.dumps(app.openapi(), indent=2) + "\n"
    for target in [root / "docs/openapi.json", root / "frontend/src/types/openapi.json"]:
        target.write_text(schema, encoding="utf-8")
    print("Exported current OpenAPI schemas (no database writes).")


if __name__ == "__main__":
    main()
