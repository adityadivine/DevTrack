const $ = id => document.getElementById(id);
const demo = new URLSearchParams(location.search).has("demo");
const demoKey = "devtrack.workspace.demo.v1";
const states = ["To do", "Attempted", "Solved"];
const stages = ["Saved", "Applied", "OA", "Interview", "Offer", "Rejected", "Withdrawn"];
const closed = ["Rejected", "Withdrawn"];
const difficulties = ["Easy", "Medium", "Hard"];
const labels = {
	overview: ["Overview", "Your practice, applications, and next steps."],
	practice: ["Practice", "Track problems, take notes, and schedule reviews."],
	applications: ["Applications", "Manage your pipeline and stay on top of follow-ups."]
};
const endpoint = { practice: "/dsa", applications: "/applications" };
let data;
let view = "overview";
let editing;
let previousFocus;
let toastTimer;
const filters = { practice: { query: "", status: "", difficulty: "" }, applications: { query: "", status: "" } };
const editor = $("editor");
const confirmation = $("confirm");
const command = $("command");

function element(tag, className, content) {
	const node = document.createElement(tag);
	if (className) node.className = className;
	if (content !== undefined) node.textContent = content;
	return node;
}

function offsetDate(offset = 0) {
	const date = new Date();
	date.setHours(12, 0, 0, 0);
	date.setDate(date.getDate() + offset);
	return date;
}

function calendarKey(date) {
	return Number.isFinite(+date) ? new Intl.DateTimeFormat("sv-SE", {
		year: "numeric", month: "2-digit", day: "2-digit"
	}).format(date) : "";
}

function shortDate(date) {
	return new Date(date + "T12:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function seedDemo() {
	const problems = [
		["Merge Intervals", "LeetCode", "Medium", "Solved", 0, "Intervals", 1],
		["Number of Islands", "LeetCode", "Medium", "Solved", -1, "Graphs", -1],
		["Valid Parentheses", "LeetCode", "Easy", "Solved", -1, "Stacks", 3],
		["Course Schedule", "LeetCode", "Medium", "Attempted", -1, "Graphs", null],
		["Binary Search", "LeetCode", "Easy", "Solved", -3, "Binary search", 0],
		["Array Division", "CSES", "Medium", "Solved", -3, "Binary search", null],
		["Two Sum", "LeetCode", "Easy", "Solved", -3, "Arrays", null],
		["Distinct Numbers", "CSES", "Easy", "Solved", -5, "Sets", null],
		["Longest Substring", "LeetCode", "Medium", "Solved", -6, "Sliding window", null],
		["Traffic Lights", "CSES", "Hard", "Solved", -6, "Ordered sets", null]
	];
	const applications = [
		["Northstar Labs", "Backend Engineer", "Interview", 0],
		["Sable Systems", "Platform Engineer", "OA", 2],
		["Fern Software", "Software Engineer", "Applied", 4],
		["Juniper Computing", "Full Stack Engineer", "Applied", null],
		["Fallow Studio", "Software Engineer Intern", "Saved", null],
		["Alder Works", "Graduate Engineer", "Offer", null],
		["Monograph Tools", "Backend Engineer", "Rejected", null]
	];
	return {
		practice: problems.map(([problem, platform, difficulty, state, day, tag, review], index) => ({
			_id: "sample-problem-" + index, problem, platform, difficulty, state, tags: [tag],
			createdAt: offsetDate(day).toISOString(),
			solvedAt: state === "Solved" ? offsetDate(day).toISOString() : null,
			reviewOn: review === null ? "" : calendarKey(offsetDate(review))
		})),
		applications: applications.map(([company, role, status, followUp], index) => ({
			_id: "sample-application-" + index, company, role, status,
			createdAt: offsetDate(-index).toISOString(),
			followUpOn: followUp === null ? "" : calendarKey(offsetDate(followUp))
		}))
	};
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
			const [practice, applications] = await Promise.all([
				devtrackRequest(endpoint.practice, { authenticated: true }),
				devtrackRequest(endpoint.applications, { authenticated: true })
			]);
			data = { practice, applications };
		}
	} catch (error) {
		$("load-error-message").textContent = "Could not load the workspace. " + error.message;
		$("load-error").hidden = false;
	} finally {
		$("retry").disabled = false;
		$("main").removeAttribute("aria-busy");
		render();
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
	$("metric-solved").textContent = practice.filter(item => entryState("practice", item) === "Solved").length;
	$("metric-solved-detail").textContent = problemDays(practice, 7).reduce((sum, day) => sum + day.count, 0) + " in the last 7 days";
	$("metric-open").textContent = open.length;
	$("metric-open-detail").textContent = open.filter(item => item.status === "Interview").length + " at interview stage";
	$("metric-due").textContent = dueNow.length;
	$("metric-due-detail").textContent = dueNow.filter(task => task.date < today).length + " overdue";
	renderChart();

	$("agenda").replaceChildren(...due.map(({ kind, item, date }) => actionRow(
		kind, item, kind === "practice" ? "Review problem" : "Follow up · " + item.role,
		formatActionDate(date, today), "action-date" + (date < today ? " overdue" : "")
	)));
	$("agenda-empty").hidden = due.length > 0;
	$("agenda-empty").textContent = "Set a review or follow-up date to see it here.";

	$("pipeline").replaceChildren(...stages.map(stage => {
		const item = element("li");
		const button = element("button", "pipeline-tile");
		const count = applications.filter(application => application.status === stage).length;
		button.type = "button";
		button.append(element("strong", "", count), element("span", "", stage));
		button.setAttribute("aria-label", stage + ": " + count + " applications");
		button.addEventListener("click", () => {
			filters.applications = { query: "", status: stage };
			location.hash = "applications";
		});
		item.append(button);
		return item;
	}));
	$("recent").replaceChildren(...practice.slice(0, 3).map(item =>
		actionRow("practice", item, item.platform + " · " + item.difficulty, entryState("practice", item))
	));
	$("recent-empty").hidden = practice.length > 0;
	$("recent-empty").textContent = "Log your first problem to start tracking practice.";
}

function renderRecords() {
	const current = filters[view];
	const all = data?.[view] ?? [];
	const matching = all.filter(item => {
		const searchable = [item.problem, item.platform, item.company, item.role, item.notes, ...(item.tags ?? [])];
		return (!current.status || current.status === entryState(view, item))
			&& (!current.difficulty || current.difficulty === item.difficulty)
			&& searchable.some(value => value?.toLowerCase().includes(current.query) || !current.query);
	});
	$("record-count").textContent = data ? matching.length + " of " + all.length + " entries" : "";
	$("record-list").replaceChildren(...matching.map(item => {
		const row = element("li");
		const name = element("div", "record-name");
		const kind = view;
		const date = entryDate(kind, item);
		const details = kind === "practice" ? [item.platform, ...(item.tags ?? [])] : [item.role];
		if (date) details.push((kind === "practice" ? "Review " : "Follow-up ") + shortDate(date));
		name.append(element("strong", "", entryTitle(kind, item)), element("small", "", details.join(" · ")));
		const badges = element("div", "badges");
		badges.append(element("span", "badge", entryState(kind, item)));
		if (item.difficulty) badges.append(element("span", "badge", item.difficulty));
		const edit = element("button", "button", "Edit");
		edit.type = "button";
		edit.setAttribute("aria-label", "Edit " + entryTitle(kind, item));
		edit.dataset.entryId = entryId(item);
		edit.addEventListener("click", () => openEditor(kind, item));
		row.append(name, badges, edit);
		return row;
	}));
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
		["Applications", () => { location.hash = "applications"; }]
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
	if (view === "overview" && data) renderOverview();
	if (view !== "overview") renderRecords();
}

function updateView() {
	const hash = location.hash.slice(1);
	view = Object.hasOwn(labels, hash) ? hash : "overview";
	const [title, description] = labels[view];
	$("page-title").textContent = title;
	$("page-description").textContent = description;
	$("crumb").textContent = title;
	document.title = title + " · DevTrack";
	$("overview").hidden = view !== "overview";
	$("records").hidden = view === "overview";
	$("add-problem").hidden = view === "applications";
	$("add-application").hidden = view === "practice";
	document.querySelectorAll("[data-view]").forEach(link => {
		link.removeAttribute("aria-current");
		if (link.dataset.view === view) link.setAttribute("aria-current", "page");
	});
	if (view !== "overview") {
		const options = view === "practice" ? states : stages;
		$("filter").replaceChildren(new Option("All statuses", ""), ...options.map(option => new Option(option)));
		$("search").value = filters[view].query;
		$("filter").value = filters[view].status;
		$("difficulty-filter").hidden = view !== "practice";
		$("difficulty-filter").value = filters[view].difficulty ?? "";
	}
	render();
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
		["followUpOn", "Next follow-up", "date"]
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
}

async function saveEntry(payload) {
	const { kind, item } = editing;
	const id = item && entryId(item);
	const timestamp = new Date().toISOString();
	const changed = demo ? {
		...item, ...payload, _id: id ?? crypto.randomUUID(), createdAt: item?.createdAt ?? timestamp,
		...(kind === "practice" && payload.state === "Solved" && (!item || entryState(kind, item) !== "Solved")
			? { solvedAt: timestamp } : {})
	} : await devtrackRequest(endpoint[kind] + (id ? "/" + encodeURIComponent(id) : ""), {
		method: id ? "PUT" : "POST", authenticated: true, body: payload
	});
	if (demo && kind === "practice" && payload.state !== "Solved") changed.solvedAt = null;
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
			method: "DELETE", authenticated: true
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
	if (!demo && !localStorage.getItem("token")) {
		location.replace("login.html");
		return;
	}
	const systemTheme = matchMedia("(prefers-color-scheme: dark)");
	const applyTheme = () => setTheme(localStorage.getItem("theme") ?? (systemTheme.matches ? "dark" : "light"));
	applyTheme();
	systemTheme.addEventListener("change", applyTheme);
	$("theme").addEventListener("click", () => {
		localStorage.setItem("theme", document.documentElement.dataset.theme === "dark" ? "light" : "dark");
		applyTheme();
	});
	$("demo-banner").hidden = !demo;
	$("session-label").textContent = demo ? "Sign in" : "Sign out";
	$("session").addEventListener("click", () => {
		if (!demo) localStorage.removeItem("token");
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
