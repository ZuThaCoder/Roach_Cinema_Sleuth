
const API = "https://api.tvmaze.com";
const form = document.querySelector("#search-form");
const loadButton = document.querySelector("#load-button");
const message = document.querySelector("#message");
const peopleBox = document.querySelector("#people");
const genreSelect = document.querySelector("#genre");
const statusSelect = document.querySelector("#status");

let shows = []; 

form.addEventListener("submit", function (event) {
  event.preventDefault(); //Stops form submit from refreshing the page

  const mode = form.elements.mode.value; //Queries for radio button in form

  const query = document.querySelector("#search").value.trim();
  
  if (!query) return;

  if (mode === "show") loadShows(query); //Checks which radio buttton is active and adjusts accordingly
  else loadPeople(query);
});


genreSelect.addEventListener("change", updateDashboard); //Changes 
statusSelect.addEventListener("change", updateDashboard);

// Shared fetch helper: one place to check response.ok
async function getJSON(path) {
  const response = await fetch(API + path);
  if (!response.ok) throw new Error("Request failed (" + response.status + ")");
  return response.json();
}

// Adjusts tvmaze data to fit into table
function normalize(show, extra) {
  return {
    id: show.id,
    name: show.name,
    rating: show.rating && show.rating.average ? show.rating.average : "n/a",
    genres: show.genres || [],
    status: show.status || "Unknown",
    premiered: show.premiered || "n/a",
    image: show.image ? (show.image.original || show.image.medium) : "",
    summary: stripTags(show.summary),
    typicalRuntime: show.averageRuntime || show.runtime || 0, // minutes per episode
    totalRuntime: undefined, // undefined = not loaded yet, null = unavailable, number = minutes
    extra: extra || ""
  };
}

// TVmaze summaries come back as HTML (<p>, <b>...). Keep only the text.
function stripTags(html) {
  if (!html) return "";
  return new DOMParser().parseFromString(html, "text/html").body.textContent.trim();
}

// Function to show Summary of show once button is pressed
function loadSummary(show) {
  document.querySelector("#summary-title").textContent = show.name;
  document.querySelector("#summary-text").textContent =
    show.summary || "No summary available for this show.";

  const imageBox = document.querySelector("#summary-image");
  imageBox.replaceChildren();
  if (show.image) {
    const img = document.createElement("img");
    img.src = show.image;
    img.alt = "Poster for " + show.name;
    imageBox.append(img);
  } else {
    const placeholder = document.createElement("div");
    placeholder.className = "noimg";
    placeholder.textContent = "No image";
    imageBox.append(placeholder);
  }

  const panel = document.querySelector("#summary");
  panel.hidden = false;
  panel.scrollIntoView({ behavior: "smooth", block: "nearest" });

  loadSeasons(show);
}







let summaryRequest = 0; // lets us ignore a slow response if another show was clicked





// Count episodes per season using /shows/:id/episodes

async function loadSeasons(show) {
  const heading = document.querySelector("#seasons-heading");
  const list = document.querySelector("#seasons-list");
  const thisRequest = ++summaryRequest;

  list.replaceChildren();
  heading.hidden = false;
  heading.textContent = "Loading seasons...";

  try {
    const episodes = await getJSON("/shows/" + show.id + "/episodes");
    if (thisRequest !== summaryRequest) return; // a newer click took over

    const counts = new Map(); // season number -> episode count
    for (const ep of episodes) {
      counts.set(ep.season, (counts.get(ep.season) || 0) + 1);
    }

    if (counts.size === 0) {
      heading.textContent = "No episode data available.";
      return;
    }

    const seasonNumbers = Array.from(counts.keys()).sort(function (a, b) { return a - b; });
    heading.textContent = seasonNumbers.length + (seasonNumbers.length === 1 ? " season, " : " seasons, ") +
      episodes.length + (episodes.length === 1 ? " episode" : " episodes");

    for (const n of seasonNumbers) {
      const c = counts.get(n);
      list.append(Object.assign(document.createElement("li"), {
        textContent: "Season " + n + ": " + c + (c === 1 ? " episode" : " episodes")
      }));
    }
  } catch (error) {
    if (thisRequest !== summaryRequest) return;
    heading.textContent = "Could not load season info.";
    console.error(error.message);
  }
}

// Function to calculate runtime
function formatRuntime(minutes) {
  if (minutes === undefined) return "Loading...";
  if (!minutes) return "n/a";
 
  const hours = Math.floor(minutes / 60); //Finds the amount of hours for each saeason of a show
  const mins = minutes % 60;
  return hours > 0 ? hours + "h " + mins + "m" : mins + "m"; //Ternary operator to return runtime
}

const sleep = function (ms) { 
     return new Promise(function (r) 
    { 
        setTimeout(r, ms); 
    }); 
};



// Sum the runtime of every episode: /shows/:id/episodes
async function fetchTotalRuntime(show) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const response = await fetch(API + "/shows/" + show.id + "/episodes");
    if (response.status === 429) { // TVmaze rate limit: wait and retry
      await sleep(2000);
      continue;
    }
    if (!response.ok) throw new Error("Request failed (" + response.status + ")");
    const episodes = await response.json();
    let total = 0;

    for (const ep of episodes) total += ep.runtime || show.typicalRuntime; //Retrieval of show run time, and estimates if no runtime available

    return total;
  }
  throw new Error("Rate limited"); //In case error of too many requests occurs
}

let runtimeRun = 0; // lets an old batch stop when a new search starts

// Load runtimes one show at a time 
// (TVmaze only allows about 20 requests every 10 seconds)

async function loadRuntimes(records) {
  const thisRun = ++runtimeRun;

  for (const show of records) {
    if (thisRun !== runtimeRun) return;
    
    try {
            show.totalRuntime = await fetchTotalRuntime(show); //Calling the async function to load according to timers
        } 
    
    catch (error) 
    {
      show.totalRuntime = null;
      console.error(error.message);
    }
    
    if (thisRun !== runtimeRun) return;
    const cell = document.querySelector('[data-runtime="' + show.id + '"]');
    if (cell) cell.textContent = formatRuntime(show.totalRuntime);

    await sleep(500); //Sleep function called to delay next request
  }
}

// Function that searches shows by title: /search/shows?q=
async function loadShows(query) {
  startLoading();
  try {
    const results = await getJSON("/search/shows?q=" + encodeURIComponent(query));
    shows = results.map(function (r) { return normalize(r.show); });
    finishLoad(shows.length + " shows found for \"" + query + "\".");
  } catch (error) {
    fail(error);
  }
}

// Step 1 of cast search: find people matching the name
async function loadPeople(query) {
  startLoading();
  try {
    const results = await getJSON("/search/people?q=" + encodeURIComponent(query));//"encodeURIComponent(query)" used to safely inject string into url
    
    shows = [];
    renderFilters();
    updateDashboard();
    peopleBox.replaceChildren();
    if (results.length === 0) {
      message.textContent = "No people found for \"" + query + "\".";
      return;
    }
    for (const r of results.slice(0, 8)) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = r.person.name;
      btn.addEventListener("click", function () { loadCredits(r.person); });
      peopleBox.append(btn);
    }
    peopleBox.hidden = false;
    message.textContent = "Pick a person to see the shows they have been in.";
  } catch (error) {
    fail(error);
  } finally {
    loadButton.disabled = false;
  }
}

// Step 2: every show that person has been cast in
async function loadCredits(person) {
  startLoading();
  try {
    const credits = await getJSON("/people/" + person.id + "/castcredits?embed=show");
    const seen = new Set();
    shows = [];
    for (const credit of credits) {
      const show = credit._embedded && credit._embedded.show;
      if (!show || seen.has(show.id)) continue;
      seen.add(show.id);
      shows.push(normalize(show));
    }
    finishLoad(person.name + " appears in " + shows.length + " shows.", true);
  } catch (error) {
    fail(error);
  }
}

// Calls for Cast list for a selected to fill the Cast Div (show: /shows/:id/cast)
async function loadCast(show) {

  const section = document.querySelector("#cast");
  const list = document.querySelector("#cast-list");

  document.querySelector("#cast-title").textContent = "Cast of " + show.name;
  list.replaceChildren();
  section.hidden = false;

  try {
    const cast = await getJSON("/shows/" + show.id + "/cast");
    if (cast.length === 0) list.textContent = "No cast listed.";
    
    for (const c of cast) {
      const li = document.createElement("li");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = c.person.name;
      btn.title = "See other shows with " + c.person.name;
      btn.addEventListener("click", function () {
        form.elements.mode.value = "cast";
        loadCredits(c.person);
      });
      li.append(btn, " as " + c.character.name);
      list.append(li);
    }

    section.scrollIntoView({ behavior: "smooth", block: "nearest" });

  } 
  
  catch (error) 
  {
    list.textContent = "Could not load the cast.";
    console.error(error.message);
  }
}

function startLoading() {
  loadButton.disabled = true;
  message.textContent = "Loading...";
  peopleBox.hidden = true;
  document.querySelector("#cast").hidden = true;
  document.querySelector("#summary").hidden = true;
  runtimeRun++; // stop loading runtimes for the previous results
}

function finishLoad(text, keepPeople) {
  renderFilters();
  updateDashboard();
  message.textContent = text;
  loadButton.disabled = false;
  loadRuntimes(shows);
}

function fail(error) {
  message.textContent = "Could not load shows. Try again.";
  console.error(error.message);
  loadButton.disabled = false;
}

// Fill the genre and status dropdowns from whatever was loaded
function renderFilters() {
  const genres = new Set();
  const statuses = new Set();
  for (const s of shows) {
    s.genres.forEach(function (g) { genres.add(g); });
    statuses.add(s.status);
  }
  fillSelect(genreSelect, "All genres", genres);
  fillSelect(statusSelect, "All statuses", statuses);
}

function fillSelect(select, allLabel, values) {
  select.replaceChildren(new Option(allLabel, "all"));
  for (const v of Array.from(values).sort()) select.append(new Option(v, v));
}

// Applies the dropdown filters and redraw the table to show applicable status/genre
function updateDashboard() {
  const genre = genreSelect.value;
  const status = statusSelect.value;
  const visible = shows.filter(function (show) {
    const matchesGenre = genre === "all" || show.genres.includes(genre);
    const matchesStatus = status === "all" || show.status === status;
    return matchesGenre && matchesStatus;
  });
  showTable(visible);
  if (shows.length > 0) {
    message.textContent = "Showing " + visible.length + " of " + shows.length + " shows.";
  }
}




//Populates the table with the API records
function showTable(records) {
  const tableBody = document.querySelector("#show-rows");
  tableBody.replaceChildren();
  for (const show of records) {
    const row = tableBody.insertRow();
    row.insertCell().textContent = show.name;
    row.insertCell().textContent = show.rating;
    row.insertCell().textContent = show.genres.join(", ") || "n/a";
    row.insertCell().textContent = show.status;
    row.insertCell().textContent = show.premiered;
    const runtimeCell = row.insertCell();
    runtimeCell.dataset.runtime = show.id;
    runtimeCell.textContent = formatRuntime(show.totalRuntime);
    const summaryBtn = document.createElement("button");
    summaryBtn.type = "button";
    summaryBtn.textContent = "View summary";
    summaryBtn.addEventListener("click", function () { loadSummary(show); });
    row.insertCell().append(summaryBtn);

    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = "View cast";
    btn.addEventListener("click", function () { loadCast(show); });
    row.insertCell().append(btn);
  }
}