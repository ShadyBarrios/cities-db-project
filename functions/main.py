import json
import os
import psycopg
from psycopg import sql
from firebase_functions import https_fn

# Tables the frontend may read, mapped to their primary key (used for a stable
# ORDER BY so pages don't overlap or skip rows). See schema.sql.
TABLE_IDENTIFIERS = {
    "unified_requests": "request_id",
    "nyc_requests": "unique_key",
    "la_requests": "srnumber",
}
DEFAULT_TABLE = "unified_requests"
DEFAULT_LIMIT = 50
MAX_LIMIT = 50


def json_response(body: dict, status: int = 200) -> https_fn.Response:
    # default=str turns TIMESTAMP (datetime) values into strings.
    return https_fn.Response(
        json.dumps(body, default=str),
        status=status,
        mimetype="application/json",
    )


def extract_int(req: https_fn.Request, name: str, default: int) -> int:
    try:
        return int(req.args.get(name, default))
    except (TypeError, ValueError):
        return default


@https_fn.on_request(secrets=["DATABASE_URL"]) # hiding this from frontend
def get_service_requests(req: https_fn.Request) -> https_fn.Response:
    """ 
        table is the name of the database table to query
        limit is the max number of tuples to return
        offset is the current tuple we are at in the current table

        request: GET /api/requests?table=<name>&limit=<n>&offset=<n>
        returns: {"attributes": [...], "tuples": [[...], ...], "nextPageAvailable": <bool>}

        even though only 50 are displayed at most, one extra is fetched to know if there's another page
        that can be fetched after this one
    """

    """ count=1 doesn't mean anything here, it's just used as an identifier
        for the code to know which query to run

        request: GET /api/requests?table=<name>&count=1
        returns: {"total": <row count>}

        this is its own 'async' query so that loading totals doesn't block
    """

    # gets the db url from environment vars
    dbURL = os.environ.get("DATABASE_URL")
    if not dbURL:
        return json_response({"error": "DATABASE_URL is missing"}, 500)

    # get the table name from the request, defaulting to DEFAULT_TABLE
    table = req.args.get("table", DEFAULT_TABLE)
    if table not in TABLE_IDENTIFIERS :
        return json_response({"error": f"Unknown table '{table}'"}, 400)

    #input sanitization
    limit = min(max(extract_int(req, "limit", DEFAULT_LIMIT), 1), MAX_LIMIT) # at most fetches the number of tuples in table
    offset = max(extract_int(req, "offset", 0), 0) # at least 0 (start of table)

    # determine if this is a count query or a page query
    if req.args.get("count"):
        countQuery = sql.SQL("SELECT COUNT(*) FROM {table}").format(table=sql.Identifier(table))

        try:
            with psycopg.connect(dbURL, connect_timeout=5) as conn: # 5 second tolerance for db connection
                with conn.cursor() as cur:
                    cur.execute(countQuery)
                    total = cur.fetchone()[0] # get total number of tuples in table
            return json_response({"total": total}) # send as json response to frontend
        except Exception as exc:
            return json_response({"error": str(exc)}, 500)
    else:
        pageQuery = sql.SQL("SELECT * FROM {table} ORDER BY {key} LIMIT %s OFFSET %s").format(
            table=sql.Identifier(table),
            key=sql.Identifier(TABLE_IDENTIFIERS [table]),
        )

        try:
            with psycopg.connect(dbURL, connect_timeout=5) as conn:
                with conn.cursor() as cur:
                    cur.execute(pageQuery, (limit + 1, offset)) # 'limit + 1' to check if there's another page
                    attributes = [attribute.name for attribute in cur.description]
                    tuples = cur.fetchall()

            nextPageAvailable = len(tuples) > limit
            return json_response({"attributes": attributes, "tuples": tuples[:limit], "nextPageAvailable": nextPageAvailable})
        except Exception as exc:
            return json_response({"error": str(exc)}, 500)
