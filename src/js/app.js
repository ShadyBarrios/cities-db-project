// Switches between the landing page (dataset picker) and the table view.
// The chosen dataset is kept in the URL hash (e.g. #nyc_requests), so refresh
// keeps it and the browser Back button returns to the landing page.

import { show_table } from "./table.js";

const DATASETS = ["la_requests", "nyc_requests", "unified_requests"];

const landingView = document.getElementById("landing-view");
const tableView = document.getElementById("table-view");
const items = [...document.querySelectorAll("#dataset-list li")];
const select = document.getElementById("dataset-select");

let activeDataset = 0;

function set_active(i) {
  activeDataset = (i + items.length) % items.length; // wrap around
  items.forEach((li, j) => {
    li.classList.toggle("active", j === activeDataset);
    li.setAttribute("aria-selected", j === activeDataset);
  });
}

function route() {
  const name = location.hash.slice(1);
  if (DATASETS.includes(name)) {
    landingView.hidden = true;
    tableView.hidden = false;
    select.value = name;
    show_table(name);
  } else {
    tableView.hidden = true;
    landingView.hidden = false;
  }
}

function open(name) {
  location.hash = name; // triggers route() via hashchange
}

// Landing: arrow keys move, Enter opens (only while the landing page is shown).
document.addEventListener("keydown", (e) => {
  if (landingView.hidden) return;
  if (e.key === "ArrowDown") { e.preventDefault(); set_active(activeDataset + 1); }
  else if (e.key === "ArrowUp") { e.preventDefault(); set_active(activeDataset - 1); }
  else if (e.key === "Enter") { e.preventDefault(); open(items[activeDataset].dataset.table); }
});

items.forEach((li, i) => {
  li.addEventListener("mouseenter", () => set_active(i));
  li.addEventListener("click", () => open(li.dataset.table));
});

// Table view: dropdown switches dataset.
select.addEventListener("change", () => open(select.value));

window.addEventListener("hashchange", route);

set_active(0);
route();
