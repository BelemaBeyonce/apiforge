"""Repeatable authenticated demo against a migrated database."""

import argparse
import os

import httpx

TASK = {
    "title": "Interview demo: output prediction",
    "description": "Predict sum([1, 2, 3]).",
    "language": "python",
    "difficulty": "easy",
    "expected_outcome": "6",
    "criteria": [
        {
            "name": "output",
            "kind": "exact",
            "reference": "6",
            "weight": 1,
        }
    ],
}


def demo(client):
    login = client.post(
        "/api/v1/auth/login",
        json={
            "email": os.environ["DEMO_ADMIN_EMAIL"],
            "password": os.environ["DEMO_ADMIN_PASSWORD"],
        },
    )
    login.raise_for_status()

    token = login.json()["access_token"]
    client.headers.update({"Authorization": f"Bearer {token}"})

    print("Administrator authentication verified.")

    response = client.post("/api/v1/tasks", json=TASK)
    response.raise_for_status()

    task = response.json()
    revision = task["revision"]
    url = f"/api/v1/tasks/{task['id']}"

    try:
        for answer, expected in [("6", 100), ("7", 0)]:
            result = client.post(
                url + "/evaluations",
                json={"response": answer},
            )
            result.raise_for_status()

            assert result.json()["score"] == expected

            print(f"Response {answer!r}: score={result.json()['score']}")

        result = client.get(url + "/evaluations")
        result.raise_for_status()
        assert result.json()["total"] == 2

        revised = client.put(
            url,
            json={
                **TASK,
                "title": "Revised interview demo",
                "expected_revision": revision,
            },
        )
        revised.raise_for_status()

        revision = revised.json()["revision"]
        assert revision == 2

        evaluation_id = result.json()["items"][0]["id"]

        stored = client.get(f"/api/v1/evaluations/{evaluation_id}")
        stored.raise_for_status()

        assert stored.json()["task_snapshot"]["revision"] == 1

        page = client.get(
            "/api/v1/tasks",
            params={
                "language": "python",
                "difficulty": "easy",
                "limit": 1,
            },
        )
        page.raise_for_status()
        assert page.json()["total"] >= 1

        invalid = client.post(
            url + "/evaluations",
            json={"response": ""},
        )
        assert invalid.status_code == 422

        print("History persisted; invalid response rejected.")

    finally:
        client.delete(
            url,
            headers={"If-Match": str(revision)},
        ).raise_for_status()

    assert client.get(url).status_code == 404

    retained = client.get(f"/api/v1/evaluations/{evaluation_id}")
    retained.raise_for_status()

    assert retained.json()["task_snapshot"]["revision"] == 1

    print("Task revision and snapshot integrity verified.")
    print("Task archived; evaluation history retained.")
    print("Authenticated API integration demo passed.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--in-process", action="store_true")
    parser.add_argument("--url", default="http://127.0.0.1:8000")
    args = parser.parse_args()

    if args.in_process:
        from fastapi.testclient import TestClient

        from app.main import app

        with TestClient(app) as client:
            demo(client)
    else:
        with httpx.Client(base_url=args.url, timeout=10) as client:
            demo(client)
