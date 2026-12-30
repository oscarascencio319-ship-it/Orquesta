(() => {
  "use strict";

  const categories = ["partituras", "videos", "audios"];
  const categoryLabels = { partituras: "Partituras", videos: "Videos", audios: "Audios" };
  const icons = { partituras: "♬", videos: "▷", audios: "♫" };
  let resources = [];
  let events = [];
  let catalogError = "";
  let selectedSongId = "";
  let calendarMonth = new Date();
  let selectedCalendarDate = "";

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
  const localDate = date => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  };
  const prettyDate = (dateString, options = { day: "numeric", month: "short" }) => new Intl.DateTimeFormat("es", options).format(new Date(`${dateString}T12:00:00`));

  function resolveResourcePath(path) {
    if (typeof path !== "string" || !path.trim() || path.startsWith("/") || path.includes("\\") || path.split("/").some(part => !part || part === "." || part === "..")) {
      throw new Error(`Ruta de recurso no válida: ${path}`);
    }
    const siteRoot = new URL("./", document.baseURI);
    const url = new URL(path.split("/").map(encodeURIComponent).join("/"), siteRoot);
    if (url.origin !== siteRoot.origin || !url.pathname.startsWith(siteRoot.pathname)) {
      throw new Error(`La ruta debe apuntar a un archivo del mismo repositorio: ${path}`);
    }
    return url.href;
  }

  function validateResource(item) {
    if (!item || typeof item !== "object" || !item.id || !item.title || !categories.includes(item.category)) {
      throw new Error("Cada recurso necesita id, título y una categoría válida.");
    }
    const file = String(item.file || "");
    const href = resolveResourcePath(file);
    if (item.category === "partituras") {
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.songId || "") || !item.songTitle) {
        throw new Error("Cada partitura necesita songId y songTitle para agruparse en su carpeta de canción.");
      }
      if (!file.startsWith(`assets/partituras/${item.songId}/`)) {
        throw new Error(`La partitura debe guardarse dentro de assets/partituras/${item.songId}/.`);
      }
    }
    return {
      id: String(item.id),
      title: String(item.title),
      category: item.category,
      subtitle: String(item.subtitle || ""),
      tag: String(item.tag || categoryLabels[item.category]),
      file,
      href,
      format: String(item.format || file.split(".").pop().toUpperCase()),
      songId: String(item.songId || ""),
      songTitle: String(item.songTitle || ""),
      composer: String(item.composer || "")
    };
  }

  function validateEvent(item) {
    const validTypes = ["Ensayo", "Presentación", "Otro"];
    if (!item || typeof item !== "object" || !item.id || !item.title || !/^\d{4}-\d{2}-\d{2}$/.test(item.date) || Number.isNaN(new Date(`${item.date}T12:00:00`).getTime()) || !validTypes.includes(item.type)) {
      throw new Error("Cada fecha necesita id, título, fecha AAAA-MM-DD y tipo Ensayo, Presentación u Otro.");
    }
    return {
      id: String(item.id),
      title: String(item.title),
      type: item.type,
      date: item.date,
      time: String(item.time || ""),
      location: String(item.location || "")
    };
  }

  async function loadCatalog() {
    const response = await fetch("./catalog.json");
    if (!response.ok) throw new Error(`No se pudo cargar catalog.json (HTTP ${response.status}).`);
    const catalog = await response.json();
    if (!catalog || !Array.isArray(catalog.resources) || !Array.isArray(catalog.events)) {
      throw new Error("catalog.json debe incluir arreglos resources y events.");
    }
    resources = catalog.resources.map(validateResource);
    events = catalog.events.map(validateEvent);
    const songTitles = new Map();
    resources.filter(resource => resource.category === "partituras").forEach(resource => {
      const existingTitle = songTitles.get(resource.songId);
      if (existingTitle && existingTitle !== resource.songTitle) {
        throw new Error(`Todas las partes de ${resource.songId} deben usar el mismo songTitle.`);
      }
      songTitles.set(resource.songId, resource.songTitle);
    });
    $("#catalog-status").textContent = `${resources.length} recursos · ${events.length} fechas`;
  }

  function renderRoute() {
    const route = location.hash.slice(1).split("/");
    let view = route[0] || "inicio";
    let songId = "";
    if (view === "partituras" && route[1]) {
      try {
        songId = decodeURIComponent(route.slice(1).join("/"));
      } catch {
        songId = "";
      }
      if (!getSongGroups().some(group => group.id === songId)) {
        songId = "";
        history.replaceState(null, "", "#partituras");
      }
    }
    if (!["inicio", ...categories, "calendario"].includes(view)) {
      view = "inicio";
      history.replaceState(null, "", "#inicio");
    }
    selectedSongId = songId;
    $$(".view-section").forEach(section => section.classList.toggle("active", section.id === `view-${view}`));
    $$(".nav-link").forEach(link => link.classList.toggle("active", link.dataset.view === view));
    $("#breadcrumb-current").textContent = view === "inicio" ? "Inicio" : categoryLabels[view] || "Calendario";
    document.title = `${view === "inicio" ? "Inicio" : categoryLabels[view] || "Calendario"} — Compás`;
    if (view === "calendario") renderCalendar();
    if (view === "partituras") renderLibrary("partituras");
    if (view === "inicio") renderUpcoming();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function navigateTo(view) {
    const hash = `#${view}`;
    if (location.hash !== hash) history.pushState(null, "", hash);
    renderRoute();
  }

  function openSongFolder(songId) {
    history.pushState({ folderParent: location.hash || "#partituras" }, "", `#partituras/${encodeURIComponent(songId)}`);
    renderRoute();
  }

  function closeSongFolder() {
    if (history.state && history.state.folderParent) {
      history.back();
      return;
    }
    navigateTo("partituras");
  }

  function getSongGroups() {
    const groups = new Map();
    resources.filter(resource => resource.category === "partituras").forEach(resource => {
      if (!groups.has(resource.songId)) {
        groups.set(resource.songId, {
          id: resource.songId,
          title: resource.songTitle,
          composer: resource.composer,
          parts: []
        });
      }
      const group = groups.get(resource.songId);
      if (!group.composer && resource.composer) group.composer = resource.composer;
      group.parts.push(resource);
    });
    return [...groups.values()].sort((a, b) => a.title.localeCompare(b.title, "es"));
  }

  function renderCounts() {
    categories.forEach(category => {
      const target = $(`[data-count="${category}"]`);
      target.textContent = category === "partituras"
        ? getSongGroups().length
        : resources.filter(resource => resource.category === category).length;
    });
  }

  function renderFilters(category) {
    const select = $(`#filter-${category}`);
    const selected = select.value;
    const tags = [...new Set(resources.filter(resource => resource.category === category).map(resource => resource.tag))].sort((a, b) => a.localeCompare(b, "es"));
    const label = category === "partituras" ? "Todas las canciones" : `Todos los ${category === "videos" ? "videos" : "audios"}`;
    select.innerHTML = `<option value="">${label}</option>${tags.map(tag => `<option value="${escapeHtml(tag)}">${escapeHtml(tag)}</option>`).join("")}`;
    if (tags.includes(selected)) select.value = selected;
  }

  function emptyResourceState(category, folderOpen = false) {
    if (catalogError) {
      return `<div class="empty-state"><span>!</span><h3>No se pudo cargar el catálogo</h3><p>${escapeHtml(catalogError)} Revisa el archivo <code>catalog.json</code> en la raíz del repositorio.</p></div>`;
    }
    if (category === "partituras" && folderOpen) {
      return '<div class="empty-state"><span>♬</span><h3>No hay partes que coincidan</h3><p>Prueba con otra búsqueda o filtro para ver las partituras de esta canción.</p></div>';
    }
    if (category === "partituras") {
      return '<div class="empty-state"><span>♬</span><h3>Aún no hay canciones</h3><p>Crea una carpeta por canción en <code>assets/partituras/</code> y registra cada PDF en <code>catalog.json</code> usando el mismo <code>songId</code> y <code>songTitle</code>.</p></div>';
    }
    const label = category === "partituras" ? "partituras" : category === "videos" ? "videos" : "audios";
    return `<div class="empty-state"><span>${icons[category]}</span><h3>Aún no hay ${label}</h3><p>Sube el archivo a <code>assets/${category}/</code>, agrégalo en <code>catalog.json</code> y publica los cambios del repositorio.</p></div>`;
  }

  function songFolderCard(group) {
    const partCount = group.parts.length;
    const detail = group.composer || `${partCount} ${partCount === 1 ? "partitura" : "partituras"}`;
    return `<article class="resource-card song-folder-card">
      <button class="folder-open" type="button" data-open-song="${escapeHtml(group.id)}" aria-label="Abrir carpeta de ${escapeHtml(group.title)}">
        <span class="folder-art"><span class="folder-icon" aria-hidden="true"><span>♫</span></span><span class="art-label">${partCount} ${partCount === 1 ? "PARTE" : "PARTES"}</span></span>
        <span class="folder-info"><span class="resource-meta">CANCIÓN · ${escapeHtml(group.id)}</span><strong>${escapeHtml(group.title)}</strong><span class="resource-subtitle">${escapeHtml(detail)}</span><span class="folder-action">Abrir carpeta <span aria-hidden="true">↗</span></span></span>
      </button>
    </article>`;
  }

  function resourceCard(resource) {
    const artClass = resource.category === "partituras" ? "art-score" : resource.category === "videos" ? "art-video" : "art-audio";
    return `<article class="resource-card">
      <div class="resource-art ${artClass}"><span class="art-label">${escapeHtml(resource.tag)}</span><span class="art-symbol" aria-hidden="true">${icons[resource.category]}</span></div>
      <div class="resource-info"><div class="resource-meta">${escapeHtml(resource.format)} · ${escapeHtml(resource.tag)}</div>
      <h3 title="${escapeHtml(resource.title)}">${escapeHtml(resource.title)}</h3><p class="resource-subtitle">${escapeHtml(resource.subtitle || resource.file)}</p>
      <div class="resource-actions"><span>En el repositorio</span><button data-detail="${escapeHtml(resource.id)}">Abrir recurso ↗</button></div></div></article>`;
  }

  function renderLibrary(category) {
    const search = $(`#search-${category}`).value.trim().toLocaleLowerCase("es");
    const filter = $(`#filter-${category}`).value;
    if (category === "partituras") {
      renderSongFolders(search, filter);
      return;
    }
    const filtered = resources.filter(resource => resource.category === category)
      .filter(resource => !filter || resource.tag === filter)
      .filter(resource => !search || `${resource.title} ${resource.subtitle} ${resource.tag} ${resource.file}`.toLocaleLowerCase("es").includes(search));
    $(`#result-${category}`).textContent = `${filtered.length} ${filtered.length === 1 ? "recurso" : "recursos"}`;
    $(`#grid-${category}`).innerHTML = filtered.length ? filtered.map(resourceCard).join("") : emptyResourceState(category);
  }

  function renderSongFolders(search, filter) {
    const header = $("#song-folder-header");
    const groups = getSongGroups();
    const group = groups.find(item => item.id === selectedSongId);
    if (group) {
      header.hidden = false;
      $("#song-folder-title").textContent = group.title;
      $("#song-folder-subtitle").textContent = group.composer || `${group.parts.length} partituras y partes`;
      $("#song-folder-path").textContent = `assets/partituras/${group.id}/`;
      const groupMatchesSearch = !search || `${group.title} ${group.id} ${group.composer}`.toLocaleLowerCase("es").includes(search);
      const parts = group.parts.filter(resource => !filter || resource.tag === filter)
        .filter(resource => groupMatchesSearch || `${resource.title} ${resource.subtitle} ${resource.tag} ${resource.file}`.toLocaleLowerCase("es").includes(search));
      $("#result-partituras").textContent = `${parts.length} ${parts.length === 1 ? "partitura" : "partituras"}`;
      $("#grid-partituras").innerHTML = parts.length ? parts.map(resourceCard).join("") : emptyResourceState("partituras", true);
      return;
    }

    header.hidden = true;
    const visibleGroups = groups.filter(item => {
      const matchesFilter = !filter || item.parts.some(part => part.tag === filter);
      const matchesSearch = !search || `${item.title} ${item.id} ${item.composer} ${item.parts.map(part => `${part.title} ${part.subtitle} ${part.tag}`).join(" ")}`.toLocaleLowerCase("es").includes(search);
      return matchesFilter && matchesSearch;
    });
    $("#result-partituras").textContent = `${visibleGroups.length} ${visibleGroups.length === 1 ? "canción" : "canciones"}`;
    if (visibleGroups.length) {
      $("#grid-partituras").innerHTML = visibleGroups.map(songFolderCard).join("");
    } else if (groups.length && !catalogError) {
      $("#grid-partituras").innerHTML = '<div class="empty-state"><span>⌕</span><h3>No encontramos canciones</h3><p>Prueba con otro título, compositor o parte.</p></div>';
    } else {
      $("#grid-partituras").innerHTML = emptyResourceState("partituras");
    }
  }

  function eventDateParts(dateString) {
    const date = new Date(`${dateString}T12:00:00`);
    return { day: date.toLocaleDateString("es", { day: "2-digit" }), month: date.toLocaleDateString("es", { month: "short" }).replace(".", "") };
  }

  function upcomingEvents(limit = 3) {
    const today = localDate(new Date());
    return events.filter(event => event.date >= today).sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`)).slice(0, limit);
  }

  function renderUpcoming() {
    const container = $("#upcoming-events");
    const upcoming = upcomingEvents(3);
    if (!upcoming.length) {
      container.innerHTML = `<div class="empty-agenda">${catalogError ? "No se pudo leer la agenda del catálogo." : "No hay fechas próximas. Añade ensayos o presentaciones a events en catalog.json."}</div>`;
      return;
    }
    container.innerHTML = upcoming.map(event => {
      const parts = eventDateParts(event.date);
      return `<div class="upcoming-row"><div class="date-tile"><strong>${parts.day}</strong><span>${escapeHtml(parts.month)}</span></div><div class="event-copy"><strong>${escapeHtml(event.title)}</strong><span>${escapeHtml(event.time || "Hora por confirmar")} · ${escapeHtml(event.location || "Lugar por confirmar")}</span></div><span class="event-kind">${escapeHtml(event.type)}</span></div>`;
    }).join("");
  }

  function renderCalendar() {
    const year = calendarMonth.getFullYear();
    const month = calendarMonth.getMonth();
    $("#calendar-month").textContent = new Intl.DateTimeFormat("es", { month: "long", year: "numeric" }).format(calendarMonth);
    const firstDay = new Date(year, month, 1);
    const startOffset = (firstDay.getDay() + 6) % 7;
    const gridStart = new Date(year, month, 1 - startOffset);
    const today = localDate(new Date());
    const weekdays = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
    const cells = weekdays.map(day => `<div class="weekday">${day}</div>`);
    for (let index = 0; index < 42; index++) {
      const date = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + index);
      const dateValue = localDate(date);
      const dayEvents = events.filter(event => event.date === dateValue);
      const classes = ["day-cell"];
      if (date.getMonth() !== month) classes.push("outside-month");
      if (dateValue === today) classes.push("today");
      cells.push(`<button class="${classes.join(" ")}" data-calendar-date="${dateValue}" aria-label="${escapeHtml(prettyDate(dateValue, { weekday: "long", day: "numeric", month: "long", year: "numeric" }))}${dayEvents.length ? `, ${dayEvents.length} eventos` : ""}"><span class="day-number">${date.getDate()}</span><span class="day-events">${dayEvents.slice(0, 3).map(event => `<i class="day-event ${event.type === "Presentación" ? "concert" : event.type === "Otro" ? "other" : ""}"></i>`).join("")}</span>${dayEvents.length > 3 ? `<span class="more-events">+${dayEvents.length - 3}</span>` : ""}</button>`);
    }
    $("#calendar-grid").innerHTML = cells.join("");
    renderAgenda();
  }

  function renderAgenda() {
    const container = $("#agenda-list");
    let list;
    if (selectedCalendarDate) {
      list = events.filter(event => event.date === selectedCalendarDate).sort((a, b) => a.time.localeCompare(b.time));
      $("#agenda-heading").textContent = prettyDate(selectedCalendarDate, { day: "numeric", month: "long" });
    } else {
      list = upcomingEvents(12);
      $("#agenda-heading").textContent = "Fechas próximas";
    }
    if (!list.length) {
      container.innerHTML = `<p class="empty-agenda">${catalogError ? "No se pudo cargar catalog.json." : selectedCalendarDate ? "No hay eventos para este día." : "No hay fechas próximas. Añade eventos en catalog.json."}</p>`;
      return;
    }
    container.innerHTML = list.map(event => {
      const parts = eventDateParts(event.date);
      const meta = `${prettyDate(event.date, { weekday: "short" })} · ${event.time || "Hora por confirmar"}${event.location ? ` · ${event.location}` : ""}`;
      return `<div class="agenda-row"><div class="agenda-date"><strong>${parts.day}</strong><span>${escapeHtml(parts.month)}</span></div><div class="agenda-details"><strong>${escapeHtml(event.title)}</strong><span>${escapeHtml(meta)}</span><span class="agenda-badge">${escapeHtml(event.type)}</span></div></div>`;
    }).join("");
  }

  function showResourceDetail(id) {
    const resource = resources.find(item => item.id === id);
    if (!resource) return;
    const artClass = resource.category === "partituras" ? "art-score" : resource.category === "videos" ? "art-video" : "art-audio";
    const content = $("#detail-content");
    content.innerHTML = `<div class="detail-wrap"><div class="resource-art ${artClass}"><span class="art-label">${escapeHtml(resource.tag)}</span><span class="art-symbol">${icons[resource.category]}</span></div><div class="detail-head"><div><div class="resource-meta">${escapeHtml(categoryLabels[resource.category])} · ${escapeHtml(resource.format)}</div><h2>${escapeHtml(resource.title)}</h2><p>${escapeHtml(resource.subtitle || resource.file)}</p></div><button class="detail-close" aria-label="Cerrar detalles">×</button></div><div class="detail-media"></div></div>`;
    $(".detail-close", content).addEventListener("click", () => $("#detail-dialog").close());
    const media = $(".detail-media", content);
    if (resource.category === "audios" || resource.category === "videos") {
      const player = document.createElement(resource.category === "audios" ? "audio" : "video");
      player.className = "detail-player";
      player.controls = true;
      player.preload = "metadata";
      player.src = resource.href;
      if (resource.category === "videos") player.playsInline = true;
      media.append(player);
    }
    const link = document.createElement("a");
    link.className = "detail-download";
    link.href = resource.href;
    link.target = "_blank";
    link.rel = "noopener";
    link.textContent = resource.category === "partituras" ? "Abrir partitura ↗" : "Abrir archivo del repositorio ↗";
    media.append(link);
    $("#detail-dialog").showModal();
  }

  document.addEventListener("click", event => {
    const folderControl = event.target.closest("[data-open-song]");
    if (folderControl) {
      openSongFolder(folderControl.dataset.openSong);
      return;
    }
    if (event.target.closest("#song-folder-back")) {
      closeSongFolder();
      return;
    }
    const viewControl = event.target.closest("[data-view]");
    if (viewControl) {
      event.preventDefault();
      navigateTo(viewControl.dataset.view);
      return;
    }
    const detailControl = event.target.closest("[data-detail]");
    if (detailControl) {
      showResourceDetail(detailControl.dataset.detail);
      return;
    }
    const calendarControl = event.target.closest("[data-calendar-date]");
    if (calendarControl) {
      selectedCalendarDate = selectedCalendarDate === calendarControl.dataset.calendarDate ? "" : calendarControl.dataset.calendarDate;
      renderCalendar();
    }
  });

  categories.forEach(category => {
    $(`#search-${category}`).addEventListener("input", () => renderLibrary(category));
    $(`#filter-${category}`).addEventListener("change", () => renderLibrary(category));
  });
  $("#prev-month").addEventListener("click", () => { calendarMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() - 1, 1); selectedCalendarDate = ""; renderCalendar(); });
  $("#next-month").addEventListener("click", () => { calendarMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1); selectedCalendarDate = ""; renderCalendar(); });
  $("#today-button").addEventListener("click", () => { calendarMonth = new Date(); selectedCalendarDate = localDate(new Date()); renderCalendar(); });
  $("#detail-dialog").addEventListener("click", event => { if (event.target === event.currentTarget) $("#detail-dialog").close(); });
  window.addEventListener("hashchange", renderRoute);
  window.addEventListener("popstate", renderRoute);

  async function initialize() {
    $("#today-label").textContent = new Intl.DateTimeFormat("es", { weekday: "short", day: "numeric", month: "short" }).format(new Date());
    try {
      await loadCatalog();
      categories.forEach(renderFilters);
    } catch (error) {
      catalogError = error.message || "Error al cargar el catálogo.";
      $("#catalog-status").textContent = "Error al cargar catalog.json";
      $("#catalog-status").classList.add("status-error");
      console.error("No se pudo cargar el catálogo de la orquesta.", error);
    }
    categories.forEach(renderLibrary);
    renderCounts();
    renderUpcoming();
    renderRoute();
  }

  initialize();
})();
