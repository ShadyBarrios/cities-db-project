// these are the attributes we decided to be the 'important' ones to show
// other columns can be displayed with the '+' option
export const DEFAULT_ATTRIBUTES = {
  la_requests: [
    "srnumber", "createddate", "updateddate", "owner", "requesttype", "status",
    "servicedate", "closeddate", "address", "zipcode", "latitude", "longitude", "apc",
    "cdmember", "ncname", "resolution_hours", "requestsource"
  ],
  nyc_requests: [
    "unique_key", "created_date", "closed_date", "agency_name", "descriptor",
    "incident_zip", "incident_address", "city", "status",
    "resolution_action_updated_date", "borough", "council_district",
    "police_precinct", "latitude", "longitude", "resolution_hours", "open_data_channel_type"
  ],
  unified_requests: [
    "request_id", "source_city", "created_at", "closed_at", "updated_at", "status",
    "agency", "request_type", "postal_code", "address", "district",
    "police_precinct", "latitude", "longitude", "resolution_hours",
    "channel",
  ],
};

// which attributes each dataset can be filtered on
export const FILTER_ATTRIBUTES = {
  la_requests: {
    choice: ["ncname", "status", "owner", "requesttype", "requestsource", "zipcode"],
    range: "createddate",
  },
  nyc_requests: {
    choice: ["borough", "agency", "complaint_type", "open_data_channel_type", "status", "incident_zip"],
    range: "created_date",
  },
  unified_requests: {
    choice: ["source_city", "status_std", "channel_std", "request_type", "agency", "postal_code", "district"],
    range: "created_at",
  },
};

// Makes filtering much more legigible for users
// still allows schema naming in the backend
export const FILTER_LABELS = {
  // LA
  ncname: "Neighborhood",
  owner: "Agency",
  requesttype: "Request Type",
  requestsource: "Submission Channel",
  zipcode: "ZIP Code",
  createddate: "Created Date",
  // NYC
  borough: "Borough",
  complaint_type: "Request Type",
  open_data_channel_type: "Submission Channel",
  incident_zip: "ZIP Code",
  created_date: "Created Date",
  // Unified
  source_city: "City",
  status_std: "Status",
  channel_std: "Submission Channel",
  request_type: "Request Type",
  postal_code: "ZIP Code",
  district: "District",
  created_at: "Created Date",
  // shared
  status: "Status",
  agency: "Agency",
};

export function filter_label(attribute) {
  return FILTER_LABELS[attribute] ?? attribute;
}
