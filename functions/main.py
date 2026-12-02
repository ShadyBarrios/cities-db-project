import json
import os
import psycopg
from firebase_functions import https_fn


@https_fn.on_request(secrets=["DATABASE_URL"])
def get_service_requests(req: https_fn.Request) -> https_fn.Response:
    db_url = os.environ.get("DATABASE_URL")
    if not db_url:
        return https_fn.Response(
            json.dumps({"connected": False, "error": "DATABASE_URL is missing"}),
            status=500,
            mimetype="application/json",
        )

    try:
        with psycopg.connect(db_url, connect_timeout=5) as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT 1;")
                cur.execute(
                    "SELECT table_name FROM information_schema.tables "
                    "WHERE table_schema = 'public' ORDER BY table_name;"
                )
                tables = [row[0] for row in cur.fetchall()]

        return https_fn.Response(
            json.dumps({"connected": True, "tables": tables}),
            status=200,
            mimetype="application/json",
        )
    except Exception as exc:
        return https_fn.Response(
            json.dumps({"connected": False, "error": str(exc)}),
            status=500,
            mimetype="application/json",
        )