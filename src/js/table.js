// Loads data from backend to populate frontend table
//
// Backend endpoints (PostgreSQL queries behind /api, see functions/main.py):
//   request: GET /api/requests?table=<name>&limit=50&offset=<n>
//   returns: { "attributes": [...], "tuples": [[...], ...], "nextPageAvailable": true }
//   
//   request: GET /api/requests?table=<name>&count=1
//   returns: { "total": 123456 }
//   this one is done 'async' to prevent blocking
//
//   both take the current filters too (see filters.js)
//
import { DEFAULT_ATTRIBUTES } from "./attributes.js";
import { set_filters_table, on_filters_apply, filter_params } from "./filters.js";

// important consts
const API_URL = "/api/requests";
const PAGE_SIZE = 50;

let currentTable = null;
let page = 1; // used for pagination
let nextPageAvailable = false;
let totalPages = null; // total count fetched async
let loadId = 0; // which page load is currently active (essentially page - 1)
let countId = 0; // same, for count requests (switching datasets)

let schema = [];   // every attribute included in dataset
let currentRequests = [];  // the current page, kept so adding a column needs no refetch
const shownAttributes = {};

const headerRow = document.querySelector("#data-table thead tr");
const body = document.querySelector("#data-table tbody");
const statusEl = document.getElementById("status");
const prevButton = document.getElementById("prev-btn");
const nextButton = document.getElementById("next-btn");
const pageInput = document.getElementById("page-input");
const pageTotal = document.getElementById("page-total");
const attributeMenuElement = document.getElementById("column-menu");
const attributeMenuList = attributeMenuElement.querySelector("ul");

// returns the attributes being displayed
function visible_attributes() {
  if(shownAttributes[currentTable] == null){
    shownAttributes[currentTable] = [...DEFAULT_ATTRIBUTES[currentTable]];
  }

  return shownAttributes[currentTable];
}

// returns attributes in schema that are not shown
function hidden_attributes() {
  const visibleAttributes = visible_attributes();

  return schema.filter((name) => !visibleAttributes.includes(name));
}

function render() {
  const visibleAttributes = visible_attributes();

  // get the schema index of each visible attribute
  const indexes = visibleAttributes.map((name) => schema.indexOf(name));

  const defaultAttributes = DEFAULT_ATTRIBUTES[currentTable];

  const headers = visibleAttributes.map((name) => {
    const tableHeader = document.createElement("th");
    tableHeader.append(name);

    // allow optional attributes to be removed
    if (!defaultAttributes.includes(name)) {
      const removeButton = document.createElement("button");
      removeButton.type = "button";
      removeButton.className = "remove-col";
      removeButton.textContent = "×";
      removeButton.title = `Remove ${name}`;
      removeButton.setAttribute("aria-label", `Remove column ${name}`);
      removeButton.addEventListener("click", () => remove_attribute(name));
      tableHeader.appendChild(removeButton);
    }
    return tableHeader;
  });

  // "+" option at the end only shows if there are still attributes to add
  const thereAreHiddenAttributes = hidden_attributes().length > 0;
  if (thereAreHiddenAttributes) {
    const tableHeader = document.createElement("th");
    tableHeader.className = "add-col";
    const addButton = document.createElement("button");
    addButton.type = "button";
    addButton.textContent = "+";
    addButton.title = "Add a column";
    addButton.setAttribute("aria-label", "Add a column");
    addButton.addEventListener("click", (e) => {
      e.stopPropagation();

      if(attributeMenuElement.hidden){
        open_attribute_menu(addButton);
      }
      else{
        close_attribute_menu();
      }
    });
    tableHeader.appendChild(addButton);
    headers.push(tableHeader);
  }

  headerRow.replaceChildren(...headers);

  // request = one tuple from the backend, tableRow = its <tr>
  body.replaceChildren(...currentRequests.map((request) => {
    const tableRow = document.createElement("tr");
    for (const i of indexes) {
      const cell = document.createElement("td");
      cell.textContent = request[i] ?? ""; // NULL values show as empty cells
      tableRow.appendChild(cell);
    }
    // empty cell under the "+" header
    if (thereAreHiddenAttributes) tableRow.appendChild(document.createElement("td"));
    return tableRow;
  }));
}

function open_attribute_menu(button) {
  attributeMenuList.replaceChildren(...hidden_attributes().map((name) => {
    const li = document.createElement("li");
    const item = document.createElement("button");
    item.type = "button";
    item.setAttribute("role", "menuitem");
    item.textContent = name;
    item.addEventListener("click", () => add_attribute(name));
    li.appendChild(item);
    return li;
  }));

  // position: fixed so the table's horizontal scroll box can't clip the menu.
  attributeMenuElement.hidden = false;
  const r = button.getBoundingClientRect();
  const left = Math.min(r.right - attributeMenuElement.offsetWidth, window.innerWidth - attributeMenuElement.offsetWidth - 8);
  attributeMenuElement.style.left = `${Math.max(8, left)}px`;
  attributeMenuElement.style.top = `${r.bottom + 4}px`;
}

function close_attribute_menu() {
  attributeMenuElement.hidden = true;
}

function add_attribute(name) {
  shownAttributes[currentTable].push(name);
  close_attribute_menu();
  render();
  update_status();
}

function remove_attribute(name) {
  shownAttributes[currentTable] = shownAttributes[currentTable].filter((c) => c !== name);
  close_attribute_menu();
  render();
  update_status();
}

document.addEventListener("click", (e) => {
  if (!attributeMenuElement.hidden && !attributeMenuElement.contains(e.target)) close_attribute_menu();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") close_attribute_menu();
});
window.addEventListener("resize", close_attribute_menu);
window.addEventListener("scroll", close_attribute_menu);
document.querySelector(".table-wrap").addEventListener("scroll", close_attribute_menu);

function update_status() {
  const first = (page - 1) * PAGE_SIZE + 1;
  statusEl.textContent = currentRequests.length
    ? `Tuples ${first.toLocaleString()} thru ${(first + currentRequests.length - 1).toLocaleString()} | ` +
      `${visible_attributes().length} of ${schema.length} attributes`
    : "No tuples";
}

function update_pager() {
  pageInput.value = page;
  if (totalPages !== null) pageInput.max = totalPages;
  prevButton.disabled = page <= 1;
  nextButton.disabled = !nextPageAvailable;
}

async function load() {
  const id = ++loadId;
  const params = new URLSearchParams({
    table: currentTable,
    limit: PAGE_SIZE,
    offset: (page - 1) * PAGE_SIZE,
    ...filter_params(),
  });
  statusEl.textContent = "Loading…";

  try {
    const res = await fetch(`${API_URL}?${params}`);
    const data = await res.json();
    if (id !== loadId) return;
    if (!res.ok || data.error) throw new Error(data.error || `HTTP ${res.status}`);
    if (!Array.isArray(data.tuples)) throw new Error("Response has no 'tuples' array");

    schema = data.attributes;
    currentRequests = data.tuples;
    nextPageAvailable = data.nextPageAvailable;
    close_attribute_menu();
    render();
    update_status();
  } catch (err) {
    if (id !== loadId) return;
    nextPageAvailable = false;
    statusEl.textContent = `Error: ${err.message}`;
  }
  update_pager();
}

async function load_total() {
  const id = ++countId;
  const params = new URLSearchParams({ table: currentTable, count: 1, ...filter_params() });
  try {
    const res = await fetch(`${API_URL}?${params}`);
    const data = await res.json();
    if (id !== countId) return;
    if (!res.ok || data.error) throw new Error(data.error || `HTTP ${res.status}`);
    totalPages = Math.max(1, Math.ceil(data.total / PAGE_SIZE));
    pageTotal.textContent = totalPages.toLocaleString();
    update_pager();
  } catch {
    if (id === countId) pageTotal.textContent = "?";
  }
}

function go_to(target) {
  if (!Number.isFinite(target)) target = page; // sanitization
  target = Math.max(1, Math.floor(target)); // no negatives or 0
  if (totalPages !== null) target = Math.min(target, totalPages);
  if (target === page) {
    pageInput.value = page; // undo invalid input
    return;
  }
  page = target;
  load();
}

prevButton.addEventListener("click", () => go_to(page - 1));
nextButton.addEventListener("click", () => { if (nextPageAvailable) go_to(page + 1); });
// "change" fires on Enter or when the box loses focus, not on every keystroke.
pageInput.addEventListener("change", () => go_to(parseInt(pageInput.value, 10)));

// Reload from page 1 with the current filters (keeps the columns shown).
function reload() {
  page = 1;
  nextPageAvailable = false;
  totalPages = null;
  pageInput.removeAttribute("max");
  pageTotal.textContent = "…";
  close_attribute_menu();
  load();
  load_total();
}
on_filters_apply(reload);

// Show a dataset from page 1. Exported for app.js.
export function show_table(name) {
  if (name === currentTable) return;
  currentTable = name;
  set_filters_table(name);
  page = 1;
  nextPageAvailable = false;
  totalPages = null;
  pageInput.removeAttribute("max");
  pageTotal.textContent = "…";
  schema = [];
  currentRequests = [];
  close_attribute_menu();
  headerRow.replaceChildren();
  body.replaceChildren();
  load();
  load_total(); // not awaited: the table loads without waiting for the count
}
