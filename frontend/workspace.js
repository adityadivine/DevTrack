const $ = id => document.getElementById(id);
const demo = new URLSearchParams(location.search).has("demo");
const demoKey = "devtrack.workspace.demo.v1";
const states = ["To do", "Attempted", "Solved"];
const stages = ["Saved", "Applied", "OA", "Interview", "Offer", "Rejected", "Withdrawn"];
const closed = ["Rejected", "Withdrawn"];
const difficulties = ["Easy", "Medium", "Hard"];
const labels = {
	overview: ["Overview", ""],
	practice: ["Practice", "Track problems, take notes, and schedule reviews."],
	applications: ["Applications", "Manage your pipeline, prep for interviews, and follow up."],
	sheets: ["Study sheets", "Group existing practice problems into reusable plans."],
	report: ["Weekly report", "Review the last seven days and see what is due next."],
	assistant: ["Blink", "Find relevant records and get a prep plan based on your workspace."],
	import: ["Import CSV", "Map your spreadsheet columns and review the results before saving."]
};
const endpoint = { practice: "/dsa", applications: "/applications" };
let data;
let workspaceChangedElsewhere = false;
const workspaceToken = demo ? null : localStorage.getItem("token");
let view = "overview";
let editing;
let previousFocus;
let applicationLayout = "list";
let toastTimer;
const filters = {
	practice: { query: "", status: "", difficulty: "", group: "tags" },
	applications: { query: "", status: "", sort: "follow-up" }
};
const editor = $("editor");
const confirmation = $("confirm");
const command = $("command");

function element(tag, className, content) {
	const node = document.createElement(tag);
	if (className) node.className = className;
	if (content !== undefined) node.textContent = content;
	return node;
}

function shortDate(date) {
	return new Date(date + "T12:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function announce(message) {
	clearTimeout(toastTimer);
	$("announcement").hidden = false;
	$("announcement").textContent = message;
	toastTimer = setTimeout(() => { $("announcement").hidden = true; }, 4200);
}

function entryId(item) {
	return String(item._id ?? item.id);
}

function entryTitle(kind, item) {
	return kind === "practice" ? item.problem : item.company;
}

function entryState(kind, item) {
	return kind === "practice" ? item.state ?? "Solved" : item.status;
}

function entryDate(kind, item) {
	return (kind === "practice" ? item.reviewOn : item.followUpOn) || "";
}

function setTheme(value) {
	document.documentElement.dataset.theme = value;
	$("theme-label").textContent = value === "dark" ? "Light appearance" : "Dark appearance";
}

async function load() {
	$("load-error").hidden = true;
	$("retry").disabled = true;
	$("main").setAttribute("aria-busy", "true");
	try {
		if (demo) {
			const stored = localStorage.getItem(demoKey);
			data = stored ? JSON.parse(stored) : seedDemo();
			if (!stored) localStorage.setItem(demoKey, JSON.stringify(data));
		} else {
			const [practice, applications, sheets] = await Promise.all([
				devtrackRequest(endpoint.practice, { authenticated: true }),
				devtrackRequest(endpoint.applications, { authenticated: true }),
				devtrackRequest("/sheets", { authenticated: true })
			]);
			data = { practice, applications, sheets };
		}
		workspaceChangedElsewhere = false;
	} catch (error) {
		$("load-error-message").textContent = "Could not load the workspace. " + error.message;
		$("load-error").hidden = false;
	} finally {
		$("retry").disabled = false;
		$("main").removeAttribute("aria-busy");
		render();
		openLinkedEntry();
	}
}

function problemDays(problems, length) {
	const counts = new Map();
	for (const problem of problems) {
		if (entryState("practice", problem) !== "Solved") continue;
		const timestamp = problem.solvedAt ?? problem.createdAt;
		if (!timestamp) continue;
		const day = calendarKey(new Date(timestamp));
		counts.set(day, (counts.get(day) ?? 0) + 1);
	}
	return Array.from({ length }, (_, index) => {
		const date = offsetDate(index - length + 1);
		return { date, count: counts.get(calendarKey(date)) ?? 0 };
	});
}

function renderChart() {
	const length = Number($("window").value);
	const days = problemDays(data.practice, length);
	const upper = Math.max(3, ...days.map(day => day.count));
	const chart = $("chart");
	chart.style.gridTemplateColumns = "repeat(" + length + ", minmax(0, 1fr))";
	chart.replaceChildren(...days.map(({ date, count }, index) => {
		const day = element("div", "chart-day");
		const track = element("span", "chart-track");
		const bar = element("span", "chart-bar");
		bar.style.height = (100 * count / upper) + "%";
		track.append(element("span", "", count), bar);
		day.setAttribute("role", "listitem");
		day.append(element("span", "sr-only", date.toLocaleDateString(undefined, {
			weekday: "long", month: "short", day: "numeric"
		}) + ": " + count + " solved"));
		const tick = element("span", "", length === 7
			? date.toLocaleDateString(undefined, { weekday: "short" })
			: index % 2 === 0 || index === length - 1 ? String(date.getDate()) : "");
		track.setAttribute("aria-hidden", "true");
		tick.setAttribute("aria-hidden", "true");
		day.append(track, tick);
		return day;
	}));
	const total = days.reduce((sum, day) => sum + day.count, 0);
	$("chart-footer").textContent = total + " solved in the last " + length + " days";
}

function actionRow(kind, item, subtitle, trailing, trailingClass = "badge") {
	const row = element("li");
	const button = element("button", "action-row");
	const description = element("span");
	button.type = "button";
	button.dataset.entryId = entryId(item);
	description.append(element("strong", "", entryTitle(kind, item)), element("small", "", subtitle));
	button.append(description, element("span", trailingClass, trailing));
	button.addEventListener("click", () => openEditor(kind, item));
	row.append(button);
	return row;
}

function formatActionDate(date, today = calendarKey(offsetDate())) {
	if (date < today) return "Overdue · " + shortDate(date);
	if (date === today) return "Today";
	if (date === calendarKey(offsetDate(1))) return "Tomorrow";
	return shortDate(date);
}

function renderOverview() {
	const { practice, applications } = data;
	const today = calendarKey(offsetDate());
	const end = calendarKey(offsetDate(7));
	const open = applications.filter(item => !closed.includes(item.status));
	const due = [
		...practice.map(item => ({ kind: "practice", item, date: item.reviewOn })),
		...open.map(item => ({ kind: "applications", item, date: item.followUpOn }))
	].filter(task => task.date && task.date <= end).sort((a, b) => a.date.localeCompare(b.date));
	const dueNow = due.filter(task => task.date <= today);
	$("metric-solved").textContent = practice.filter(item => entryState("practice", item) === "Solved").length + " / " + practice.length;
	$("metric-solved-detail").textContent = problemDays(practice, 7).reduce((sum, day) => sum + day.count, 0) + " in the last 7 days";
	$("metric-open").textContent = open.length;
	$("metric-open-detail").textContent = open.filter(item => item.status === "Interview").length + " at interview stage";
	$("metric-due").textContent = dueNow.length;
	$("metric-due-detail").textContent = dueNow.filter(task => task.date < today).length + " overdue";
	renderChart();

	const scope = document.querySelector('input[name="agenda-scope"]:checked').value;
	const scoped = due.filter(task => scope === "today" ? task.date === today
		: scope === "overdue" ? task.date < today : task.date > today);
	const interviews = scope === "today" || scope === "upcoming" ? upcomingRounds(end)
		.filter(({ round }) => scope === "today" || round.date > today) : [];
	const prep = interviews.filter(({ round }) => round.date === today || round.tasks.some(task => !task.done));
	$("agenda-title").textContent = { today: "Today", overdue: "Overdue", upcoming: "Next 7 days" }[scope];
	const prepRows = prep.map(({ item, round }) => {
		const remaining = round.tasks.filter(task => !task.done).length;
		return actionRow("applications", item, round.title + " · " + remaining + " prep tasks left", formatActionDate(round.date, today), "action-date");
	});
	$("agenda").replaceChildren(...scoped.map(({ kind, item, date }) => actionRow(
		kind, item, kind === "practice" ? "Review problem" : "Follow up · " + item.role,
		formatActionDate(date, today), "action-date" + (date < today ? " overdue" : "")
	)), ...prepRows);
	$("agenda-empty").hidden = scoped.length + prepRows.length > 0;
	$("agenda-empty").textContent = due.length ? "No actions in this date range." : "Set a review or follow-up date to see it here.";
	renderPipeline("pipeline", applications);
}

function renderPipeline(target, applications) {
	const tracker = target === "tracker-pipeline";
	const current = filters.applications;
	const counts = new Map(stages.map(stage => [stage, 0]));
	for (const item of applications) counts.set(item.status, (counts.get(item.status) ?? 0) + 1);
	$(target).replaceChildren(...(tracker ? ["", ...stages] : stages).map(stage => {
		const item = element("li");
		const button = element("button", "pipeline-tile");
		const label = stage || "All";
		const count = stage ? counts.get(stage) : applications.length;
		button.type = "button";
		button.append(element("strong", "", count), element("span", "", label));
		button.setAttribute("aria-label", label + ": " + count + " applications");
		button.dataset.stage = stage;
		if (tracker) button.setAttribute("aria-pressed", String(stage === current.status));
		button.addEventListener("click", () => {
			current.status = stage;
			if (tracker) {
				$("filter").value = stage;
				renderRecords();
				[...$(target).querySelectorAll("button")].find(node => node.dataset.stage === stage)?.focus();
			} else {
				current.query = "";
				location.hash = "applications";
			}
		});
		item.append(button);
		return item;
	}));
}

function groupProblems(items, mode) {
	const groups = new Map();
	for (const item of items) {
		const keys = mode === "platform" ? [item.platform] : [...new Set(item.tags ?? [])];
		for (const key of keys.length ? keys : ["Untagged"]) {
			if (!groups.has(key)) groups.set(key, []);
			groups.get(key).push(item);
		}
	}
	return [...groups].sort(([left], [right]) => left.localeCompare(right));
}

function filteredRecords(kind) {
	const current = filters[kind];
	const matching = (data?.[kind] ?? []).filter(item => {
		const searchable = [item.problem, item.platform, item.company, item.role, item.notes, ...(item.tags ?? [])];
		return (!current.status || current.status === entryState(kind, item))
			&& (!current.difficulty || current.difficulty === item.difficulty)
			&& searchable.some(value => value?.toLowerCase().includes(current.query) || !current.query);
	});
	if (current.sort === "follow-up") matching.sort((a, b) =>
		(a.followUpOn || "9999").localeCompare(b.followUpOn || "9999"));
	return matching;
}

function exportRecords(kind) {
	const rows = filteredRecords(kind);
	if (!rows.length) return;
	const columns = kind === "practice"
		? ["Problem", "Platform", "Difficulty", "Status", "Tags", "Review date", "URL", "Notes"]
		: ["Company", "Role", "Stage", "Follow-up date", "URL", "Notes"];
	const values = rows.map(item => kind === "practice"
		? [item.problem, item.platform, item.difficulty, entryState(kind, item), item.tags?.join(", "), item.reviewOn, item.url, item.notes]
		: [item.company, item.role, item.status, item.followUpOn, item.url, item.notes]);
	const cell = value => {
		const raw = String(value ?? "");
		const safe = /^[\t\r\n]|^\s*[=+\-@＝＋－＠]/u.test(raw) ? "'" + raw : raw;
		return '"' + safe.replaceAll('"', '""') + '"';
	};
	const csv = [columns, ...values].map(row => row.map(cell).join(",")).join("\r\n");
	const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
	const link = element("a");
	link.href = url;
	link.download = "devtrack-" + kind + "-" + calendarKey(offsetDate()) + ".csv";
	link.click();
	setTimeout(() => URL.revokeObjectURL(url), 1000);
	announce("CSV download started for " + rows.length + (rows.length === 1 ? " entry." : " entries."));
}

async function exportWorkspace() {
	const button = $("export-workspace");
	button.disabled = true;
	try {
		if (!data) throw new Error("Load the workspace before exporting.");
		const snapshot = demo ? JSON.parse(localStorage.getItem(demoKey))
			: await devtrackRequest("/api/v1/account/export", { authenticated: true });
		if (!snapshot || (!demo && localStorage.getItem("token") !== workspaceToken)) throw new Error("Your workspace changed. Sign in and try again.");
		const records = demo
			? Object.fromEntries(["practice", "applications", "sheets"].map(kind => [kind, snapshot[kind] ?? []]))
			: snapshot.records;
		const payload = { format: "devtrack-workspace", version: 1, exportedAt: snapshot.exportedAt ?? new Date().toISOString(), demo,
			account: demo ? null : snapshot.account, records };
		const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
		const link = element("a");
		link.href = url;
		link.download = "devtrack-workspace-" + calendarKey(offsetDate()) + ".json";
		link.click();
		setTimeout(() => URL.revokeObjectURL(url), 1000);
		announce("Workspace export started. It contains your private notes and applications.");
	} catch (error) { announce("Could not export the workspace. " + error.message); }
	finally { button.disabled = false; }
}

async function exportCalendar() {
	const button = $("export-calendar");
	button.disabled = true;
	try {
		if (!data) throw new Error("Load the workspace before exporting.");
		const snapshot = demo ? JSON.parse(localStorage.getItem(demoKey)) : Object.fromEntries(await Promise.all([
			["practice", "/dsa"], ["applications", "/applications"]
		].map(async ([kind, route]) => [kind, await devtrackRequest(route, { authenticated: true })])));
		if (!snapshot || (!demo && localStorage.getItem("token") !== workspaceToken)) throw new Error("Your workspace changed. Sign in and try again.");
		const calendar = DevTrackCalendar.build(snapshot, { demo });
		if (!calendar.count) { announce("No dated reviews, follow-ups or interviews to export."); return; }
		const url = URL.createObjectURL(new Blob([calendar.text], { type: "text/calendar;charset=utf-8" }));
		const link = element("a");
		link.href = url;
		link.download = "devtrack-calendar-" + calendarKey(offsetDate()) + ".ics";
		link.click();
		setTimeout(() => URL.revokeObjectURL(url), 1000);
		announce("Calendar export started with " + calendar.count + (calendar.count === 1 ? " event. " : " events. ") + "The file does not sync.");
	} catch (error) { announce("Could not export the calendar. " + error.message); }
	finally { button.disabled = false; }
}

function renderRecords() {
	const current = filters[view];
	const all = data?.[view] ?? [];
	const matching = filteredRecords(view);
	$("export-records").disabled = !matching.length;
	const group = current.group && current.group !== "none" ? current.group : "";
	const groupedByTag = group === "tags" && matching.some(item => (item.tags ?? []).length > 1);
	$("record-count").textContent = data ? matching.length + " of " + all.length + " entries"
		+ (groupedByTag ? " · A problem can appear under multiple tags." : "") : "";
	if (view === "applications" && data) renderPipeline("tracker-pipeline", all);
	const recordRow = item => {
		const row = element("li", "record-row");
		const name = element("div", "record-name");
		const kind = view;
		const date = entryDate(kind, item);
		const details = kind === "practice" ? [item.platform, ...(item.tags ?? [])] : [item.role];
		name.append(element("strong", "", entryTitle(kind, item)), element("small", "", details.join(" · ")));
		const badges = element("div", "badges");
		badges.append(element("span", "badge", entryState(kind, item)));
		if (item.difficulty) badges.append(element("span", "badge", item.difficulty));
		if (date) badges.append(element("span", "record-date", (kind === "practice" ? "Review " : "Follow-up ") + shortDate(date)));
		const edit = element("button", "button", "Edit");
		edit.type = "button";
		edit.setAttribute("aria-label", "Edit " + entryTitle(kind, item));
		edit.dataset.entryId = entryId(item);
		edit.addEventListener("click", () => openEditor(kind, item));
		row.append(name, badges, edit);
		return row;
	};
	const boardVisible = view === "applications" && applicationLayout === "board";
	$("record-list").hidden = boardVisible;
	$("application-board").hidden = !boardVisible;
	$("application-list").setAttribute("aria-pressed", String(!boardVisible));
	$("application-board-toggle").setAttribute("aria-pressed", String(boardVisible));
	if (boardVisible) {
		$("application-board").replaceChildren(...stages.map(stage => {
			const column = element("section", "board-column");
			const entries = matching.filter(item => item.status === stage);
			const heading = element("h2", "", stage + " · " + entries.length);
			const list = element("ul", "record-list");
			list.setAttribute("aria-label", stage + " applications");
			list.append(...entries.map(recordRow));
			column.append(heading, list);
			return column;
		}));
	} else $("application-board").replaceChildren();
	$("record-list").replaceChildren(...(boardVisible ? [] : group ? groupProblems(matching, group).map(([label, entries]) => {
		const container = element("li", "practice-group");
		const heading = element("div", "group-heading");
		const solved = entries.filter(item => entryState("practice", item) === "Solved").length;
		heading.append(element("h2", "", label), element("span", "", solved + " / " + entries.length + " solved"));
		const list = element("ul", "record-list");
		list.append(...entries.map(recordRow));
		container.append(heading, list);
		return container;
	}) : matching.map(recordRow)));
	$("records-empty").hidden = matching.length > 0;
	$("records-empty").textContent = !data
		? ($("load-error").hidden ? "Loading entries…" : "Entries are unavailable.")
		: all.length ? "No entries match your filters." : "No entries yet. Add one to get started.";
}

function matchingEntries(query, kind) {
	return (data?.[kind] ?? []).filter(item => [
		item.problem, item.platform, item.company, item.role, item.notes, ...(item.tags ?? [])
	].some(value => value?.toLowerCase().includes(query)));
}

function commandResults() {
	const query = $("command-search").value.trim().toLowerCase();
	const actions = [
		["Overview", () => { location.hash = "overview"; }],
		["Practice", () => { location.hash = "practice"; }],
		...["applications", "sheets", "report", "assistant", "import"].map(kind => [labels[kind][0], () => { location.hash = kind; }])
	];
	if (data) actions.push(["Log problem", () => openEditor("practice")], ["Add application", () => openEditor("applications")]);
	const rows = actions.filter(([label]) => label.toLowerCase().includes(query)).map(([label, action]) => {
		const row = element("li");
		const button = element("button", "action-row", label);
		button.type = "button";
		button.addEventListener("click", () => {
			command.close();
			$("command-open").focus();
			action();
		});
		row.append(button);
		return row;
	});
	if (query) for (const kind of ["practice", "applications"]) {
		for (const item of matchingEntries(query, kind).slice(0, 5)) {
			const row = element("li");
			const button = element("button", "action-row", entryTitle(kind, item));
			button.type = "button";
			button.append(element("small", "", labels[kind][0] + " · " + entryState(kind, item)));
			button.addEventListener("click", () => {
				command.close();
				$("command-open").focus();
				openEditor(kind, item);
			});
			row.append(button);
			rows.push(row);
		}
	}
	$("command-results").replaceChildren(...rows);
	$("command-empty").hidden = rows.length > 0;
}

function openCommand() {
	if (editor.open || confirmation.open || command.open) return;
	$("command-search").value = "";
	commandResults();
	if (document.activeElement === document.body) $("command-open").focus();
	command.showModal();
}

function render() {
	$("add-problem").disabled = !data;
	$("add-application").disabled = !data;
	$("overview-loading").hidden = Boolean(data) || !$("load-error").hidden;
	$("overview-content").hidden = !data;
	if (view === "overview" && data) renderOverview();
	if (Object.hasOwn(filters, view)) renderRecords();
	if (view !== "overview" && !Object.hasOwn(filters, view)) renderWorkspaceTool();
}

function updateView() {
	const hash = location.hash.slice(1);
	const [route] = hash.split("/", 2);
	view = Object.hasOwn(labels, route) ? route : "overview";
	if (view !== "assistant") closeBlinkModels();
	const tracker = Object.hasOwn(filters, view);
	const [title, description] = labels[view];
	$("page-title").textContent = title;
	$("page-description").textContent = description;
	$("page-description").hidden = !description;
	$("crumb").textContent = title;
	document.title = title + " · DevTrack";
	$("overview").hidden = view !== "overview";
	$("records").hidden = !tracker;
	$("workspace-tool").hidden = tracker || view === "overview";
	$("add-problem").hidden = view !== "practice" && view !== "overview";
	$("add-application").hidden = view !== "applications" && view !== "overview";
	document.querySelectorAll("[data-view]").forEach(link => {
		link.removeAttribute("aria-current");
		if (link.dataset.view === view) link.setAttribute("aria-current", "page");
	});
	if (tracker) {
		const options = view === "practice" ? states : stages;
		$("filter").replaceChildren(new Option("All statuses", ""), ...options.map(option => new Option(option)));
		$("search").value = filters[view].query;
		$("filter").value = filters[view].status;
		$("difficulty-filter").hidden = view !== "practice";
		$("difficulty-filter").value = filters[view].difficulty ?? "";
		$("group-label").hidden = view !== "practice";
		$("sort-label").hidden = view !== "applications";
		$("application-layout").hidden = view !== "applications";
		$("tracker-pipeline").hidden = view !== "applications";
		$("group").value = filters.practice.group;
		$("sort").value = filters.applications.sort;
	}
	render();
	openLinkedEntry();
	animateWorkspace($("content"));
}

function openLinkedEntry() {
	const [, sourceId] = location.hash.slice(1).split("/", 2);
	if (editor.open || !sourceId || !Object.hasOwn(filters, view)) return;
	const item = data?.[view]?.find(entry => entryId(entry) === sourceId);
	if (item) openEditor(view, item);
}

const fieldSets = {
	practice: [
		["problem", "Problem name", "text", 200, true, "wide"],
		["platform", "Platform", "text", 80, true],
		["difficulty", "Difficulty", difficulties],
		["state", "Practice status", states],
		["reviewOn", "Next review", "date"],
		["tags", "Tags, separated by commas", "text", 328, false, "wide"]
	],
	applications: [
		["company", "Company", "text", 120, true],
		["role", "Role", "text", 120, true],
		["status", "Stage", stages],
		["followUpOn", "Next follow-up", "date"],
		["description", "Job description", "textarea", 4000, false, "wide"]
	]
};

function formField([name, caption, type, maxLength, required, className], item) {
	const label = element("label", className);
	label.append(element("span", "", caption));
	let control;
	if (Array.isArray(type)) {
		control = element("select");
		control.append(...type.map(value => new Option(value)));
	} else if (type === "textarea") {
		control = element("textarea");
	} else {
		control = element("input");
		control.type = type;
	}
	control.name = name;
	if (control.tagName === "SELECT") control.setAttribute("aria-label", caption);
	control.required = Boolean(required);
	if (maxLength) control.maxLength = maxLength;
	const value = item[name];
	if (value != null) control.value = Array.isArray(value) ? value.join(", ") : value;
	label.append(control);
	return label;
}

function openEditor(kind, item) {
	previousFocus = document.activeElement;
	editing = { kind, item };
	const isPractice = kind === "practice";
	const defaults = isPractice ? { state: "Solved", difficulty: "Medium" } : { status: "Applied" };
	$("editor-title").textContent = item ? "Edit " + (isPractice ? "problem" : "application")
		: isPractice ? "Log a problem" : "Add an application";
	const fields = [...fieldSets[kind], ["url", isPractice ? "Problem URL" : "Job posting URL", "url", 2048, false, "wide"],
		["notes", "Private notes", "textarea", 4000, false, "wide"]];
	$("fields").replaceChildren(...fields.map(field => formField(field, { ...defaults, ...item })));
	renderEntryDetails(kind, item);
	const shortcuts = $("date-actions");
	shortcuts.replaceChildren();
	shortcuts.hidden = !item || (!isPractice && !item.followUpOn);
	if (!shortcuts.hidden) {
		const dateInput = $("entry-form").elements.namedItem(isPractice ? "reviewOn" : "followUpOn");
		const hint = element("p", "", isPractice ? "Schedule the next review" : "Finished this follow-up?");
		const controls = element("div", "date-action-buttons");
		const status = element("p", "date-action-status");
		status.setAttribute("role", "status");
		const options = isPractice
			? [1, 3, 7].map(days => [days === 1 ? "Tomorrow" : "In " + days + " days", calendarKey(offsetDate(days))])
			: [["Clear reminder", ""]];
		for (const [label, date] of options) {
			const button = element("button", "button", label);
			button.type = "button";
			button.addEventListener("click", () => {
				dateInput.value = date;
				status.textContent = date ? "Review set for " + shortDate(date) + ". Save entry to confirm."
					: "Reminder cleared. Save entry to confirm.";
			});
			controls.append(button);
		}
		dateInput.addEventListener("input", () => { status.textContent = ""; });
		shortcuts.append(hint, controls, status);
	}
	if (item?.url && /^https?:\/\//i.test(item.url)) {
		const link = element("a", "text-link", isPractice ? "Open problem ↗" : "Open job posting ↗");
		link.href = item.url;
		link.target = "_blank";
		link.rel = "noopener noreferrer";
		$("fields").append(link);
	}
	$("delete-entry").hidden = !item;
	$("form-error").hidden = true;
	editor.showModal();
	$("fields").querySelector("input").focus();
}

function updateDataset(kind, changed, removeId) {
	const before = data ?? { practice: [], applications: [] };
	const list = before[kind];
	const id = removeId ?? entryId(changed);
	const exists = list.some(item => entryId(item) === id);
	const updated = removeId
		? list.filter(item => entryId(item) !== id)
		: exists ? list.map(item => entryId(item) === id ? changed : item) : [changed, ...list];
	const next = { ...before, [kind]: updated };
	if (demo) localStorage.setItem(demoKey, JSON.stringify(next));
	data = next;
	clearChangedWorkspaceVectors();
	if (!demo) signalWorkspaceChange();
}

function clearChangedWorkspaceVectors() {
	BlinkVectorStore.clearIfPresent().catch(() => announce("Could not clear Blink's cached vectors. Use Clear Blink vector data."));
}

function signalWorkspaceChange() {
	try { localStorage.setItem("devtrack.workspace.changed", Date.now() + ":" + Math.random()); }
	catch { /* Other tabs still verify current records before Blink presents results. */ }
}

async function saveEntry(payload) {
	const { kind, item } = editing;
	const id = item && entryId(item);
	const timestamp = new Date().toISOString();
	const changed = await writeEntry(kind, item, payload, timestamp);
	updateDataset(kind, changed);
	return entryId(changed);
}

function reportError(id, error) {
	$(id).textContent = error.message;
	$(id).hidden = false;
}

function setWorking(form, busy) {
	form.setAttribute("aria-busy", String(busy));
	form.querySelectorAll("button").forEach(button => { button.disabled = busy; });
}

function restoreFocus(id) {
	if (previousFocus?.isConnected) return previousFocus.focus();
	const replacement = id && [...document.querySelectorAll("[data-entry-id]")].find(node => node.dataset.entryId === id);
	if (replacement) return replacement.focus();
	if (view === "overview" && previousFocus?.closest(".agenda")) {
		return ($("agenda").querySelector("button") ?? $("agenda-scope").querySelector(":checked")).focus();
	}
	$(view === "applications" ? "add-application" : "add-problem").focus();
}

$("entry-form").addEventListener("submit", async event => {
	event.preventDefault();
	const form = event.currentTarget;
	const payload = Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, value.trim()]));
	$("form-error").hidden = true;
	try {
		if (["problem", "platform", "company", "role"].some(key => Object.hasOwn(payload, key) && !payload[key])) {
			throw new Error("Complete all required fields.");
		}
		if (payload.url && !/^https?:\/\//i.test(payload.url)) throw new Error("Use a link starting with https:// or http://.");
		if ("tags" in payload) {
			payload.tags = [...new Set(payload.tags.split(",").map(tag => tag.trim()).filter(Boolean))];
			if (payload.tags.length > 8 || payload.tags.some(tag => tag.length > 40)) {
				throw new Error("Use up to 8 tags with at most 40 characters each.");
			}
		}
		Object.assign(payload, collectEntryDetails(editing.kind, editing.item));
		setWorking(form, true);
		const id = await saveEntry(payload);
		editor.close();
		render();
		restoreFocus(id);
		announce("Entry saved.");
	} catch (error) {
		reportError("form-error", error);
	} finally {
		setWorking(form, false);
	}
});

$("entry-form").addEventListener("invalid", event => {
	const round = event.target.closest("details");
	if (round) round.open = true;
}, true);

$("delete-entry").addEventListener("click", () => {
	$("confirm-text").textContent = "Remove “" + entryTitle(editing.kind, editing.item) + "” from your workspace?";
	$("delete-error").hidden = true;
	confirmation.showModal();
});

$("confirm-form").addEventListener("submit", async event => {
	event.preventDefault();
	const form = event.currentTarget;
	const { kind, item } = editing;
	const id = entryId(item);
	$("delete-error").hidden = true;
	setWorking(form, true);
	try {
		if (!demo) await devtrackRequest(endpoint[kind] + "/" + encodeURIComponent(id), {
			method: "DELETE", authenticated: true,
			...(Number.isSafeInteger(item.__v) && { body: { recordVersion: item.__v } })
		});
		updateDataset(kind, undefined, id);
		confirmation.close();
		editor.close();
		render();
		restoreFocus();
		announce("Entry deleted.");
	} catch (error) {
		reportError("delete-error", error);
	} finally {
		setWorking(form, false);
	}
});

document.querySelectorAll("[data-close]").forEach(button => {
	button.addEventListener("click", () => button.closest("dialog").close());
});
[editor, confirmation].forEach(dialog => dialog.addEventListener("cancel", event => {
	if (dialog.querySelector("form").getAttribute("aria-busy") === "true") event.preventDefault();
}));

function init() {
	if (!demo && !localStorage.getItem("token") && !devtrackSameOrigin) {
		location.replace("login.html");
		return;
	}
	window.addEventListener("storage", event => {
		if (!demo && event.key === "token" && event.newValue !== workspaceToken) {
			closeBlinkModels();
			data = undefined;
			BlinkVectorStore.clear().catch(() => {}).finally(() => location.replace("login.html"));
		}
		if ((demo && event.key === demoKey) || (!demo && event.key === "devtrack.workspace.changed")) {
			workspaceChangedElsewhere = true;
			invalidateBlink();
			clearChangedWorkspaceVectors();
		}
	});
	const applyTheme = () => setTheme(localStorage.getItem("theme") ?? "dark");
	applyTheme();
	$("theme").addEventListener("click", () => {
		localStorage.setItem("theme", document.documentElement.dataset.theme === "dark" ? "light" : "dark");
		applyTheme();
	});
	$("export-workspace").addEventListener("click", exportWorkspace);
	$("export-calendar").addEventListener("click", exportCalendar);
	$("demo-banner").hidden = !demo;
	$("session-label").textContent = demo ? "Sign in" : "Sign out";
	$("session").addEventListener("click", async event => {
		if (demo) return;
		event.preventDefault();
		closeBlinkModels();
		data = undefined;
		try { await devtrackRequest("/api/v1/auth/logout", { method: "POST", authenticated: true }); }
		catch { /* The session may already be revoked or expired. */ }
		try { await BlinkVectorStore.clear(); } catch { /* Storage may be unavailable. */ }
		localStorage.removeItem("token");
		location.assign("login.html");
	});
	$("today").dateTime = calendarKey(offsetDate());
	$("today").textContent = new Date().toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
	$("add-problem").addEventListener("click", () => openEditor("practice"));
	$("add-application").addEventListener("click", () => openEditor("applications"));
	$("retry").addEventListener("click", load);
	$("command-open").addEventListener("click", openCommand);
	$("command-search").addEventListener("input", commandResults);
	if (/Mac|iPhone|iPad/.test(navigator.platform)) $("command-key").textContent = "⌘ K";
	document.addEventListener("keydown", event => {
		if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
			event.preventDefault();
			openCommand();
		}
	});
	$("window").addEventListener("change", () => { if (data) renderChart(); });
	$("export-records").addEventListener("click", () => exportRecords(view));
	$("application-list").addEventListener("click", () => { applicationLayout = "list"; renderRecords(); });
	$("application-board-toggle").addEventListener("click", () => { applicationLayout = "board"; renderRecords(); });
	$("agenda-scope").addEventListener("change", () => { if (data) renderOverview(); });
	$("group").addEventListener("change", event => {
		filters.practice.group = event.target.value;
		renderRecords();
	});
	$("sort").addEventListener("change", event => {
		filters.applications.sort = event.target.value;
		renderRecords();
	});
	$("search").addEventListener("input", event => {
		filters[view].query = event.target.value.trim().toLowerCase();
		renderRecords();
	});
	$("filter").addEventListener("change", event => {
		filters[view].status = event.target.value;
		renderRecords();
	});
	$("difficulty-filter").addEventListener("change", event => {
		filters[view].difficulty = event.target.value;
		renderRecords();
	});
	window.addEventListener("hashchange", updateView);
	updateView();
	load();
}

init();
