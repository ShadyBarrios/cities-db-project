// these are the attributes we decided to be the 'important' ones to show
// other columns can be displayed with the '+' option
export const DEFAULT_ATTRIBUTES = {
  la_requests: [
    "srnumber", "createddate", "updateddate", "owner", "requesttype", "status",
    "servicedate", "closeddate", "address", "latitude", "longitude", "apc",
    "cdmember", "ncname", "resolution_hours",
  ],
  nyc_requests: [
    "unique_key", "created_date", "closed_date", "agency_name", "descriptor",
    "incident_zip", "incident_address", "city", "status",
    "resolution_action_updated_date", "borough", "council_district",
    "police_precinct", "latitude", "longitude", "resolution_hours",
  ],
  unified_requests: [
    "request_id", "source_city", "created_at", "closed_at", "updated_at", "status",
    "agency", "request_type", "postal_code", "address", "district",
    "police_precinct", "latitude", "longitude", "resolution_hours",
  ],
};
