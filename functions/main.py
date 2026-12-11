import json
import os
from datetime import date, timedelta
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

# Attributes the frontend may filter on, per table (same list as FILTER_ATTRIBUTES in src/js/attributes.js).
# "choice": pick any of the attribute's values. "range": a from/to date range.
FILTERABLE = {
    "la_requests": {
        "choice": ["ncname", "status", "owner", "requesttype", "requestsource", "zipcode"],
        "range": "createddate",
    },
    "nyc_requests": {
        "choice": ["borough", "agency", "complaint_type", "open_data_channel_type", "status", "incident_zip"],
        "range": "created_date",
    },
    "unified_requests": {
        "choice": ["source_city", "status_std", "channel_std", "request_type", "agency", "postal_code", "district"],
        "range": "created_at",
    },
}
MAX_OPTIONS = 2000  # most distinct values returned for one filter attribute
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


def parse_date(value):
    try:
        return date.fromisoformat(value) if value else None
    except ValueError:
        return None


def build_where(req: https_fn.Request, table: str):
    """ Turns the request's filters into a WHERE clause and its parameters.

        filters = JSON object {"<attribute>": ["value", ...], ...}, only attributes in FILTERABLE
        from / to = YYYY-MM-DD, both inclusive, on the table's range attribute
    """
    conditions, params = [], []

    try:
        filters = json.loads(req.args.get("filters") or "{}")
    except ValueError:
        filters = {}
    if not isinstance(filters, dict):
        filters = {}

    for attribute in FILTERABLE[table]["choice"]:
        values = filters.get(attribute)
        if isinstance(values, list) and values:
            conditions.append(sql.SQL("{} = ANY(%s)").format(sql.Identifier(attribute)))
            params.append([str(v) for v in values])

    rangeAttribute = sql.Identifier(FILTERABLE[table]["range"])
    start, end = parse_date(req.args.get("from")), parse_date(req.args.get("to"))
    if start:
        conditions.append(sql.SQL("{} >= %s").format(rangeAttribute))
        params.append(start)
    if end:
        conditions.append(sql.SQL("{} < %s").format(rangeAttribute))
        params.append(end + timedelta(days=1))  # 'to' day is included

    if not conditions:
        return sql.SQL(""), params
    return sql.SQL(" WHERE ") + sql.SQL(" AND ").join(conditions), params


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

    """ request: GET /api/requests?table=<name>&options=1
        returns: {"options": {"<attribute>": [values...], ...}, "range": "<attribute>"}

        the values the filter popup lets you choose from

        page and count requests both take optional filters:
        &filters=<JSON {"<attribute>": [values]}>&from=YYYY-MM-DD&to=YYYY-MM-DD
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

    where, whereParams = build_where(req, table)

    # determine if this is an options, count or page query
    if req.args.get("options"):
        options = {}
        try:
            with psycopg.connect(dbURL, connect_timeout=5) as conn:
                with conn.cursor() as cur:
                    for attribute in FILTERABLE[table]["choice"]:
                        cur.execute(sql.SQL(
                            "SELECT DISTINCT {attr} FROM {table} WHERE {attr} IS NOT NULL ORDER BY {attr} LIMIT %s"
                        ).format(attr=sql.Identifier(attribute), table=sql.Identifier(table)), (MAX_OPTIONS,))
                        options[attribute] = [row[0] for row in cur.fetchall()]
            return json_response({"options": options, "range": FILTERABLE[table]["range"]})
        except Exception as exc:
            return json_response({"error": str(exc)}, 500)
    elif req.args.get("count"):
        countQuery = sql.SQL("SELECT COUNT(*) FROM {table}").format(table=sql.Identifier(table)) + where

        try:
            with psycopg.connect(dbURL, connect_timeout=5) as conn: # 5 second tolerance for db connection
                with conn.cursor() as cur:
                    cur.execute(countQuery, whereParams)
                    total = cur.fetchone()[0] # get total number of tuples in table
            return json_response({"total": total}) # send as json response to frontend
        except Exception as exc:
            return json_response({"error": str(exc)}, 500)
    else:
        pageQuery = sql.SQL("SELECT * FROM {table}{where} ORDER BY {key} LIMIT %s OFFSET %s").format(
            table=sql.Identifier(table),
            where=where,
            key=sql.Identifier(TABLE_IDENTIFIERS [table]),
        )

        try:
            with psycopg.connect(dbURL, connect_timeout=5) as conn:
                with conn.cursor() as cur:
                    cur.execute(pageQuery, (*whereParams, limit + 1, offset)) # 'limit + 1' to check if there's another page
                    attributes = [attribute.name for attribute in cur.description]
                    tuples = cur.fetchall()

            nextPageAvailable = len(tuples) > limit
            return json_response({"attributes": attributes, "tuples": tuples[:limit], "nextPageAvailable": nextPageAvailable})
        except Exception as exc:
            return json_response({"error": str(exc)}, 500)
