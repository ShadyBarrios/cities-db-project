// Filters popup: the Filters button (next to the page counter) opens a modal dialog
// where each dataset can be filtered by a few attributes (see FILTER_ATTRIBUTES).
//
// Backend:
//   request: GET /api/requests?table=<name>&options=1
//   returns: { "options": { "<attribute>": [values...], ... } }
//   page/count requests take &filters=<JSON {attribute: [values]}>&from=YYYY-MM-DD&to=YYYY-MM-DD
//
import { FILTER_ATTRIBUTES, filter_label } from "./attributes.js";

const API_URL = "/api/requests";
const SEARCH_THRESHOLD = 10; // lists longer than this get a search box

const filtersButton = document.getElementById("filters-btn");
const filtersDialog = document.getElementById("filters-dialog");
const filtersBody = document.getElementById("filters-body");
const filtersStatus = document.getElementById("filters-status");
const clearButton = document.getElementById("filters-clear");
const applyButton = document.getElementById("filters-apply");

let currentTable = null;
let onApply = () => {};
const applied = {};      // table -> { choice: {attribute: [values]}, from, to }
const optionsCache = {}; // table -> promise of { attribute: [values] }

function empty_filters() {
  return { choice: {}, from: "", to: "" };
}

function current_filters() {
  return (applied[currentTable] ??= empty_filters());
}

function active_count(f) {
  return Object.values(f.choice).filter((v) => v.length).length + (f.from || f.to ? 1 : 0);
}

function update_button() {
  const n = currentTable ? active_count(current_filters()) : 0;
  filtersButton.textContent = n ? `Filters (${n})` : "Filters";
}

// for table.js
export function set_filters_table(name) {
  currentTable = name;
  update_button();
}

export function on_filters_apply(callback) {
  onApply = callback;
}

// query parameters to add to page/count requests.
export function filter_params() {
  const f = current_filters();
  const params = {};
  const choice = Object.fromEntries(Object.entries(f.choice).filter(([, v]) => v.length));
  if (Object.keys(choice).length) params.filters = JSON.stringify(choice);
  if (f.from) params.from = f.from;
  if (f.to) params.to = f.to;
  return params;
}

// popup menu dialog
function load_options(table) {
  optionsCache[table] ??= fetch(`${API_URL}?${new URLSearchParams({ table, options: 1 })}`)
    .then(async (res) => {
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.error || `HTTP ${res.status}`);
      return data.options;
    })
    .catch((err) => {
      delete optionsCache[table]; // try again next time
      throw err;
    });
  return optionsCache[table];
}

function date_input(label, name, value) {
  const wrap = document.createElement("label");
  wrap.append(label);
  const input = document.createElement("input");
  input.type = "date";
  input.name = name;
  input.value = value;
  wrap.appendChild(input);
  return wrap;
}

// Keeps From <= To: each picker greys out dates past the other's value (min/max),
// and a typed-in date that breaks the rule is pulled back to the other's value.
function link_dates(fromInput, toInput) {
  const sync_bounds = () => {
    toInput.min = fromInput.value;
    fromInput.max = toInput.value;
  };
  fromInput.addEventListener("change", () => {
    if (fromInput.value && toInput.value && fromInput.value > toInput.value) fromInput.value = toInput.value;
    sync_bounds();
  });
  toInput.addEventListener("change", () => {
    if (fromInput.value && toInput.value && toInput.value < fromInput.value) toInput.value = fromInput.value;
    sync_bounds();
  });
  sync_bounds();
}

function range_section(attribute, f) {
  const fieldset = document.createElement("fieldset");
  const legend = document.createElement("legend");
  legend.textContent = `${filter_label(attribute)} Range`;
  const grid = document.createElement("div");
  grid.className = "grid";
  const fromLabel = date_input("From", "from", f.from);
  const toLabel = date_input("To", "to", f.to);
  link_dates(fromLabel.querySelector("input"), toLabel.querySelector("input"));
  grid.append(fromLabel, toLabel);
  fieldset.append(legend, grid);
  return fieldset;
}

function choice_section(attribute, values, selected) {
  const details = document.createElement("details");
  details.className = "filter-choice";
  details.dataset.attribute = attribute;
  const summary = document.createElement("summary");
  details.appendChild(summary);

  const refresh_summary = () => {
    const n = details.querySelectorAll("input[type=checkbox]:checked").length;
    summary.textContent = n ? `${filter_label(attribute)} (${n} selected)` : filter_label(attribute);
  };

  const list = document.createElement("div");
  list.className = "filter-options";
  for (const value of values) {
    const label = document.createElement("label");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.value = value;
    box.checked = selected.includes(String(value));
    box.addEventListener("change", refresh_summary);
    label.append(box, String(value));
    list.appendChild(label);
  }
  if (!values.length) list.textContent = "No values";

  if (values.length > SEARCH_THRESHOLD) {
    const search = document.createElement("input");
    search.type = "search";
    search.placeholder = `Search ${values.length.toLocaleString()} values…`;
    search.setAttribute("aria-label", `Search ${filter_label(attribute)} values`);
    search.addEventListener("input", () => {
      const q = search.value.toLowerCase();
      for (const label of list.children) {
        label.hidden = !label.textContent.toLowerCase().includes(q);
      }
    });
    details.appendChild(search);
  }

  details.appendChild(list);
  refresh_summary();
  return details;
}

async function open_dialog() {
  const table = currentTable;
  const config = FILTER_ATTRIBUTES[table];
  const f = current_filters();

  filtersBody.replaceChildren(range_section(config.range, f));
  filtersStatus.textContent = "Loading filter options…";
  applyButton.disabled = false;
  filtersDialog.showModal();

  try {
    const options = await load_options(table);
    if (table !== currentTable || !filtersDialog.open) return;
    filtersStatus.textContent = "";
    for (const attribute of config.choice) {
      filtersBody.appendChild(choice_section(attribute, options[attribute] ?? [], f.choice[attribute] ?? []));
    }
  } catch (err) {
    if (table === currentTable) filtersStatus.textContent = `Could not load filter options: ${err.message}`;
  }
}

function read_form() {
  const f = empty_filters();
  f.from = filtersBody.querySelector("input[name=from]")?.value ?? "";
  f.to = filtersBody.querySelector("input[name=to]")?.value ?? "";
  if (f.from && f.to && f.from > f.to) [f.from, f.to] = [f.to, f.from];

  const old = current_filters();
  for (const attribute of FILTER_ATTRIBUTES[currentTable].choice) {
    const section = filtersBody.querySelector(`details[data-attribute="${attribute}"]`);
    // options didn't load: keep whatever was applied before
    f.choice[attribute] = section
      ? [...section.querySelectorAll("input[type=checkbox]:checked")].map((b) => b.value)
      : (old.choice[attribute] ?? []);
  }
  return f;
}

filtersButton.addEventListener("click", open_dialog);

clearButton.addEventListener("click", () => {
  filtersBody.querySelectorAll("input[type=search]").forEach((i) => (i.value = ""));
  filtersBody.querySelectorAll("input[type=date]").forEach((i) => {
    i.value = "";
    i.removeAttribute("min");
    i.removeAttribute("max");
  });
  filtersBody.querySelectorAll("input[type=checkbox]").forEach((b) => (b.checked = false));
  filtersBody.querySelectorAll(".filter-options label").forEach((l) => (l.hidden = false));
  filtersBody.querySelectorAll("details summary").forEach((s) => (s.textContent = filter_label(s.parentElement.dataset.attribute)));
});

applyButton.addEventListener("click", () => {
  const before = JSON.stringify(filter_params());
  applied[currentTable] = read_form();
  filtersDialog.close();
  update_button();
  if (JSON.stringify(filter_params()) !== before) onApply();
});

filtersDialog.querySelectorAll(".close-dialog").forEach((b) =>
  b.addEventListener("click", () => filtersDialog.close())
);

// Clicking the dimmed backdrop (outside the article) closes it. Escape is handled by <dialog>.
filtersDialog.addEventListener("click", (e) => {
  if (e.target === filtersDialog) filtersDialog.close();
});
