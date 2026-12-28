function toolButton(label, action, primary = false) {
	const button = element("button", "button" + (primary ? " primary" : ""), label);
	button.type = "button";
	button.addEventListener("click", action);
	return button;
}

function animateWorkspace(node) {
	if (matchMedia("(prefers-reduced-motion: reduce)").matches || !node?.animate) return;
	node.getAnimations().filter(animation => animation.id === "workspace-enter").forEach(animation => animation.cancel());
	const animation = node.animate([{ opacity: .55, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }],
		{ duration: 240, easing: "cubic-bezier(.2,.7,.3,1)" });
	animation.id = "workspace-enter";
}

function control(caption, tag, options = {}) {
	const label = element("label", "tool-field");
	const input = Object.assign(element(tag), options);
	if (tag === "select") input.setAttribute("aria-label", caption);
	label.append(element("span", "", caption), input);
	return { label, input };
}

function problemPicker(selected) {
	const picked = new Set(selected);
	const wrapper = element("fieldset", "problem-picker");
	wrapper.append(element("legend", "", "Linked practice problems"));
	const search = control("Find a problem", "input", { type: "search" });
	const list = element("div", "picker-options");
	const update = () => {
		const query = search.input.value.trim().toLowerCase();
		const entries = (data?.practice ?? []).filter(item =>
			picked.has(entryId(item)) || [item.problem, item.platform, ...(item.tags ?? [])].join(" ").toLowerCase().includes(query));
		list.replaceChildren(...entries.map(item => {
			const id = entryId(item);
			const option = control(item.problem + " · " + item.platform, "input", { type: "checkbox", checked: picked.has(id) });
			option.input.addEventListener("change", () => {
				if (option.input.checked) picked.add(id);
				else picked.delete(id);
			});
			return option.label;
		}));
		if (!entries.length) list.append(element("p", "tool-muted", "No matching practice problems."));
	};
	search.input.addEventListener("input", update);
	wrapper.append(search.label, list);
	update();
	return { wrapper, ids: () => [...picked].filter(id => data.practice.some(item => entryId(item) === id)) };
}

let activeRoundReaders = [];
let activeRecall;

function roundEditor(round, remove) {
	const box = element("details", "round-editor");
	box.open = !round.title;
	const summary = element("summary", "", round.title || "New interview round");
	const title = control("Round title", "input", { value: round.title ?? "", maxLength: 120, required: true });
	const date = control("Interview date", "input", { type: "date", value: round.date ?? "" });
	const notes = control("Round notes", "textarea", { value: round.notes ?? "", maxLength: 4000 });
	const tasks = element("div", "checklist");
	const picker = problemPicker(round.problemIds ?? []);
	const addTask = (initial = {}) => {
		const line = element("div", "checklist-row");
		const done = Object.assign(element("input"), { type: "checkbox", checked: Boolean(initial.done) });
		done.setAttribute("aria-label", "Task complete");
		const text = Object.assign(element("input"), { value: initial.text ?? "", maxLength: 180, required: true });
		text.setAttribute("aria-label", "Preparation task");
		done.addEventListener("change", () => line.classList.toggle("completed", done.checked));
		line.classList.toggle("completed", done.checked);
		line.append(done, text, toolButton("Remove task", () => line.remove()));
		tasks.append(line);
		return text;
	};
	for (const task of round.tasks ?? []) addTask(task);
	title.input.addEventListener("input", () => { summary.textContent = title.input.value.trim() || "New interview round"; });
	box.append(summary, title.label, date.label, notes.label, picker.wrapper,
		element("h4", "", "Preparation checklist"), tasks, toolButton("Add task", () => {
			if (tasks.children.length < 30) addTask().focus();
		}), toolButton("Remove round", remove));
	return {
		box,
		title: title.input,
		read: () => ({
			...(round._id && { _id: round._id }),
			title: title.input.value.trim(), date: date.input.value, notes: notes.input.value.trim(),
			problemIds: picker.ids(),
			tasks: [...tasks.children].map(line => ({
				text: line.querySelector('input:not([type="checkbox"])').value.trim(),
				done: line.querySelector('input[type="checkbox"]').checked
			}))
		})
	};
}

function renderEntryDetails(kind, item) {
	const root = $("entry-details");
	root.replaceChildren();
	root.hidden = !item;
	activeRoundReaders = [];
	activeRecall = undefined;
	if (!item) return;
	if (kind === "practice") {
		const rating = control("Log a review", "select");
		rating.input.append(new Option("Choose recall rating", ""), ...prepRules.recallRatings.map(value => new Option(value)));
		const hint = element("p", "tool-muted", "Saving a rating schedules the next review.");
		const day = calendarKey(offsetDate());
		rating.input.addEventListener("change", () => {
			const result = rating.input.value && prepRules.nextReview(day, rating.input.value, item.reviews?.at(-1));
			hint.textContent = result ? "Next review: " + shortDate(result.nextOn) + " · " + result.interval + " days."
				: "Saving a rating schedules the next review.";
		});
		activeRecall = rating.input;
		root.append(rating.label, hint);
		const related = element("div", "related-problems");
		root.append(toolButton("Find related problems", () => {
			const query = [...(item.tags ?? []), item.notes ?? ""].join(" ").trim() || item.problem;
			const evidence = BlinkRetrieval.search(query, BlinkRetrieval.documents({ practice: data.practice }), 60)
				.filter(hit => hit.id !== entryId(item));
			const seen = new Set();
			const hits = evidence.filter(hit => {
				if (seen.has(hit.id)) return false;
				seen.add(hit.id);
				return true;
			}).slice(0, 4);
			related.replaceChildren(element("h3", "", "Related saved problems"));
			if (!hits.length) related.append(element("p", "tool-muted", "No related problems found in your notes and tags."));
			for (const hit of hits) {
				const target = data.practice.find(problem => entryId(problem) === hit.id);
				if (!target) continue;
				const row = element("p", "tool-muted");
				row.append(document.createTextNode("Matching terms: " + hit.matched.join(", ") + " · "));
				const link = sourceLink("practice", target);
				link.addEventListener("click", () => { editor.close(); });
				row.append(link);
				related.append(row);
			}
		}), related);
		if (item.reviews?.length) {
			const history = element("details", "entry-history");
			const list = element("ul", "event-list");
			for (const review of item.reviews.slice(-8).reverse()) {
				list.append(element("li", "", shortDate(review.day) + " · " + review.rating));
			}
			history.append(element("summary", "", "Recent reviews"), list);
			root.append(history);
		}
		return;
	}
	const rounds = element("div", "round-list");
	const append = round => {
		const reader = roundEditor(round, () => {
			activeRoundReaders = activeRoundReaders.filter(current => current !== reader);
			reader.box.remove();
			addRound.focus();
		});
		activeRoundReaders.push(reader);
		rounds.append(reader.box);
		return reader;
	};
	const addRound = toolButton("Add interview round", () => {
		if (activeRoundReaders.length < 30) append({}).title.focus();
	}, true);
	for (const round of item.rounds ?? []) append(round);
	const history = element("details", "entry-history");
	const events = element("ul", "event-list");
	const timeline = item.timeline?.length ? item.timeline : item.createdAt
		? [{ at: item.createdAt, text: "Application created" }] : [];
	for (const event of [...timeline].reverse()) {
		const row = element("li");
		row.append(element("time", "tool-muted", new Date(event.at).toLocaleDateString()), element("p", "", event.text));
		events.append(row);
	}
	history.append(element("summary", "", "Application timeline"), events);
	root.append(element("h3", "", "Interview preparation"), rounds, addRound, history);
}

function collectEntryDetails(kind, item) {
	if (!item) return {};
	if (kind === "practice") return activeRecall?.value
		? { recallRating: activeRecall.value, reviewDay: calendarKey(offsetDate()) } : {};
	return {
		rounds: activeRoundReaders.map(reader => reader.read()),
		...(!demo && { roundVersion: item.__v })
	};
}

async function writeEntry(kind, item, payload, timestamp = new Date().toISOString()) {
	const id = item && entryId(item);
	if (!demo) return devtrackRequest(endpoint[kind] + (id ? "/" + encodeURIComponent(id) : ""), {
		method: id ? "PUT" : "POST", authenticated: true,
		body: id && Number.isSafeInteger(item.__v) ? { ...payload, recordVersion: item.__v } : payload
	});
	const { recallRating, reviewDay, ...fields } = payload;
	const changed = { ...item, ...fields, _id: id ?? crypto.randomUUID(), createdAt: item?.createdAt ?? timestamp };
	if (kind === "practice") {
		if (entryState(kind, changed) !== "Solved") changed.solvedAt = null;
		else if (!item || entryState(kind, item) !== "Solved") changed.solvedAt = timestamp;
		if (recallRating) {
			const review = prepRules.nextReview(reviewDay, recallRating, item?.reviews?.at(-1));
			changed.reviews = [...(item?.reviews ?? []), review].slice(-500);
			changed.reviewOn = review.nextOn;
		}
	} else {
		changed.rounds = (changed.rounds ?? []).map(round => ({ ...round, _id: round._id ?? crypto.randomUUID() }));
		changed.timeline = [...(item?.timeline ?? []), ...prepRules.timelineEvents(item, changed, timestamp)].slice(-500);
	}
	return changed;
}

function upcomingRounds(end) {
	const day = calendarKey(offsetDate());
	return (data?.applications ?? []).filter(item => !closed.includes(item.status)).flatMap(item =>
		(item.rounds ?? []).filter(round => round.date && round.date >= day && round.date <= end).map(round => ({ item, round }))
	).sort((a, b) => a.round.date.localeCompare(b.round.date));
}

function sourceLink(kind, item, caption = entryTitle(kind, item)) {
	const link = element("a", "text-link", caption);
	link.href = "#" + kind + "/" + entryId(item);
	link.addEventListener("click", event => {
		const current = data?.[kind]?.find(record => entryId(record) === entryId(item));
		if (!current) {
			event.preventDefault();
			announce("This source is no longer available.");
			return;
		}
		if (location.hash === link.hash) {
			event.preventDefault();
			openEditor(kind, current);
		}
	});
	return link;
}

function toolPanel(title) {
	const panel = element("section", "panel tool-panel");
	panel.append(element("h2", "", title));
	return panel;
}

function statusText(message = "") {
	const text = element("p", "tool-muted", message);
	text.setAttribute("role", "status");
	return text;
}

function workspaceSheets() {
	const root = document.createDocumentFragment();
	const sheets = data.sheets ?? [];
	const editor = toolPanel("Create a study sheet");
	const list = element("div", "sheet-list");
	const renderForm = sheet => {
		editor.replaceChildren(element("h2", "", sheet ? "Edit " + sheet.title : "Create a study sheet"));
		const form = element("form", "tool-form");
		const title = control("Sheet name", "input", { required: true, maxLength: 120, value: sheet?.title ?? "" });
		const picker = problemPicker(sheet?.problemIds ?? []);
		const state = statusText();
		const submit = element("button", "button primary", "Save sheet");
		submit.type = "submit";
		form.append(title.label, picker.wrapper, submit, state);
		if (sheet) form.append(toolButton("Cancel", () => renderForm()));
		form.addEventListener("submit", async event => {
			event.preventDefault();
			submit.disabled = true;
			try {
				const body = { title: title.input.value.trim(), problemIds: picker.ids() };
				if (sheet && !demo) body.recordVersion = Number.isSafeInteger(sheet.__v) ? sheet.__v : 0;
				if (!body.title) throw new Error("Enter a sheet name.");
				const saved = demo ? { ...body, _id: sheet?._id ?? crypto.randomUUID() }
					: await devtrackRequest("/sheets" + (sheet ? "/" + sheet._id : ""), {
						method: sheet ? "PUT" : "POST", authenticated: true, body
					});
				const next = sheet ? sheets.map(item => item._id === saved._id ? saved : item) : [saved, ...sheets];
				saveSheets(next);
				renderWorkspaceTool();
				announce("Study sheet saved.");
			} catch (error) {
				state.textContent = error.message;
			} finally {
				submit.disabled = false;
			}
		});
		editor.append(form);
		if (sheet) title.input.focus();
	};
	renderForm();
	for (const sheet of sheets) {
		const panel = toolPanel(sheet.title);
		const problems = sheet.problemIds.map(id => data.practice.find(item => entryId(item) === id)).filter(Boolean);
		const solved = problems.filter(item => entryState("practice", item) === "Solved").length;
		const progress = element("progress", "sheet-progress");
		progress.max = Math.max(1, problems.length);
		progress.value = solved;
		progress.setAttribute("aria-label", sheet.title + " solved problems");
		const rows = element("ul", "event-list");
		for (const problem of problems) {
			const row = element("li");
			row.append(sourceLink("practice", problem), element("span", "badge", entryState("practice", problem)));
			rows.append(row);
		}
		panel.append(element("p", "tool-muted", solved + " of " + problems.length + " solved"), progress, rows,
			toolButton("Edit sheet", () => renderForm(sheet)));
		const state = statusText();
		const remove = toolButton("Delete sheet", async () => {
			if (!window.confirm("Delete “" + sheet.title + "”? Its practice problems will stay in your log.")) return;
			remove.disabled = true;
			try {
				if (!demo) await devtrackRequest("/sheets/" + sheet._id, { method: "DELETE", authenticated: true,
					body: { recordVersion: Number.isSafeInteger(sheet.__v) ? sheet.__v : 0 } });
				saveSheets(sheets.filter(item => item._id !== sheet._id));
				renderWorkspaceTool();
				announce("Study sheet deleted.");
			} catch (error) {
				state.textContent = error.message;
				remove.disabled = false;
			}
		});
		panel.append(remove, state);
		list.append(panel);
	}
	if (!sheets.length) list.append(element("p", "tool-muted", "Your study sheets will appear here."));
	root.append(editor, list);
	return root;
}

function saveSheets(sheets) {
	const next = { ...data, sheets };
	if (demo) localStorage.setItem(demoKey, JSON.stringify(next));
	data = next;
	clearChangedWorkspaceVectors();
	if (!demo) signalWorkspaceChange();
}

function reportRows(items, kind, describe, emptyMessage) {
	const list = element("ul", "event-list");
	for (const item of items) {
		const row = element("li");
		row.append(sourceLink(kind, item), element("span", "tool-muted", describe(item)));
		list.append(row);
	}
	return items.length ? list : element("p", "tool-muted", emptyMessage);
}

function weakProblems() {
	return data.practice.map(item => ({
		item, count: (item.reviews ?? []).filter(review => review.day >= calendarKey(offsetDate(-6))
			&& review.day <= calendarKey(offsetDate()) && review.rating !== "Solved independently").length
	})).filter(entry => entry.count).sort((a, b) => b.count - a.count);
}

function workspaceReport() {
	const root = document.createDocumentFragment();
	const day = calendarKey(offsetDate());
	const start = calendarKey(offsetDate(-6));
	const range = element("p", "tool-muted", shortDate(start) + " – " + shortDate(day));
	const independent = data.practice.filter(item => item.reviews?.some(review =>
		review.rating === "Solved independently" && review.day >= start && review.day <= day));
	const previousStart = calendarKey(offsetDate(-13));
	const previousEnd = calendarKey(offsetDate(-7));
	const currentSummary = prepRules.reviewSummary(data.practice, start, day);
	const previousSummary = prepRules.reviewSummary(data.practice, previousStart, previousEnd);
	const comparison = toolPanel("Review activity");
	comparison.append(element("p", "tool-muted", "Recorded ratings, not unique problems. Older history may be incomplete."));
	const totals = element("dl", "metrics");
	for (const [label, key] of [["Solved independently", "independent"], ["Needed a hint", "hint"], ["Forgot", "forgot"]]) {
		const metric = element("div");
		metric.append(element("dt", "", label), element("dd", "", String(currentSummary[key])),
			element("dd", "metric-detail", previousSummary[key] + " in the previous 7 days"));
		totals.append(metric);
	}
	comparison.append(totals, element("h3", "", "Problems reviewed in the previous 7 days"),
		reportRows(previousSummary.records, "practice", item => item.platform, "No saved review ratings in the previous 7 days."));
	const solved = toolPanel("Recalled independently");
	solved.append(reportRows(independent, "practice", item => item.platform, "No independent recall ratings this week."));

	const weak = toolPanel("Topics to revisit");
	const groups = new Map();
	for (const entry of weakProblems()) {
		for (const tag of entry.item.tags?.length ? entry.item.tags : ["Untagged"]) {
			if (!groups.has(tag)) groups.set(tag, []);
			groups.get(tag).push(entry);
		}
	}
	for (const [tag, entries] of groups) {
		weak.append(element("h3", "", tag), reportRows(entries.map(entry => entry.item), "practice", item => {
			const count = entries.find(entry => entry.item === item).count;
			return count + (count === 1 ? " difficult recall" : " difficult recalls");
		}, ""));
	}
	if (!groups.size) weak.append(element("p", "tool-muted", "No difficult recall ratings this week."));

	const deadlines = toolPanel("Due through next week");
	const end = calendarKey(offsetDate(7));
	const within = value => Boolean(value && value <= end);
	const reviews = data.practice.filter(item => within(item.reviewOn)).sort((a, b) => a.reviewOn.localeCompare(b.reviewOn));
	const followUps = data.applications.filter(item => !closed.includes(item.status) && within(item.followUpOn))
		.sort((a, b) => a.followUpOn.localeCompare(b.followUpOn));
	const roundList = element("ul", "event-list");
	for (const { item, round } of upcomingRounds(end)) {
		const row = element("li");
		row.append(sourceLink("applications", item, item.company + " · " + round.title), element("span", "tool-muted", shortDate(round.date)));
		roundList.append(row);
	}
	deadlines.append(element("h3", "", "Reviews"), reportRows(reviews, "practice", item => formatActionDate(item.reviewOn), "No reviews due."),
		element("h3", "", "Application follow-ups"), reportRows(followUps, "applications", item => formatActionDate(item.followUpOn), "No follow-ups due."),
		element("h3", "", "Interviews"), roundList.children.length ? roundList : element("p", "tool-muted", "No interviews scheduled."));
	root.append(range, comparison, solved, weak, deadlines);
	return root;
}

function assistantResults(query, selectedRound, retrieved, workspace = data) {
	const panel = toolPanel("Suggested preparation");
	const tokens = text => [...new Set((text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])
		.map(word => word.length > 4 && word.endsWith("s") ? word.slice(0, -1) : word))];
	const terms = tokens(query);
	const stop = new Set(["what", "should", "study", "before", "interview", "with", "for", "the", "next", "help", "prepare",
		"and", "or", "from", "this", "that", "your", "how", "can", "about", "into", "role"]);
	const wanted = terms.filter(term => !stop.has(term));
	const hits = retrieved ?? BlinkRetrieval.search(query, BlinkRetrieval.documents(workspace), 40);
	const evidence = new Map();
	for (const hit of hits) {
		const key = hit.type + ":" + hit.id;
		if (!evidence.has(key)) evidence.set(key, hit);
	}
	const interview = selectedRound?.item;
	const round = selectedRound?.round;
	const context = new Set(tokens([interview?.role, interview?.description, interview?.notes, round?.title, round?.notes].join(" ")));
	const linked = new Set(round?.problemIds ?? []);
	const weakness = new Map(weakProblems().map(entry => [entryId(entry.item), entry.count]));
	const today = calendarKey(offsetDate());
	const ranked = workspace.practice.map(item => {
		const words = new Set(tokens([item.problem, item.notes, ...(item.tags ?? [])].join(" ")));
		const hit = evidence.get("practice:" + entryId(item));
		const matches = hit?.matched ?? [];
		const overlap = [...context].filter(term => words.has(term) && !stop.has(term));
		const due = Boolean(item.reviewOn && item.reviewOn <= today);
		const weak = weakness.get(entryId(item)) ?? 0;
		const attached = linked.has(entryId(item));
		const retrievalScore = hit?.fusion ? hit.fusion * 300 : Math.min(hit?.score ?? 0, 10);
		const score = matches.length * 5 + retrievalScore + overlap.length * 2 + Number(attached) * 8 + Number(due) * 3 + Math.min(weak, 4);
		return { item, score, matches, overlap, due, weak, attached, hit };
	}).filter(result => wanted.length ? result.matches.length > 0 || Boolean(round && result.attached) : result.score > 0)
		.sort((a, b) => b.score - a.score).slice(0, 5);

	const steps = element("ol", "assistant-steps");
	const add = (title, detail, sources) => {
		const row = element("li");
		const citations = element("div", "citation-list");
		citations.append(...sources);
		row.append(element("h3", "", title), element("p", "", detail), citations);
		steps.append(row);
	};
	if (round) {
		const remaining = round.tasks.filter(task => !task.done);
		if (remaining.length) add("Finish the " + round.title + " checklist", remaining.map(task => task.text).join(" · "),
			[sourceLink("applications", interview)]);
		else add("Review the " + round.title + " notes", round.notes || interview.description?.slice(0, 180)
			|| "Open the application to review the round details.", [sourceLink("applications", interview)]);
	}
	for (const reason of ranked) {
		const { item, attached, due, weak, matches, overlap, hit } = reason;
		const details = [
			attached ? "Linked to this round" : "",
			due ? "Review due " + shortDate(item.reviewOn) : "",
			weak ? weak + " difficult recall rating" + (weak === 1 ? "" : "s") + " this week" : "",
			matches.includes("semantic") ? "Related by local semantic similarity" : matches.length ? "Matches: " + matches.join(", ") : "",
			hit ? "Source: " + hit.field : "",
			overlap.length ? "Interview notes or description mention " + overlap.slice(0, 4).join(", ") : ""
		].filter(Boolean);
		if (hit && hit.field !== "details") details.push("Saved " + hit.field + ": “" + hit.content.slice(0, 180) + (hit.content.length > 180 ? "…" : "") + "”");
		const sources = [sourceLink("practice", item)];
		if (interview && (attached || overlap.length)) sources.push(sourceLink("applications", interview));
		add("Practise " + item.problem, details.join(" · "), sources);
	}
	const noteMatches = wanted.length ? workspace.applications.filter(item => evidence.has("applications:" + entryId(item))).slice(0, 3) : [];
	for (const item of noteMatches) {
		if (item !== interview) add("Read " + item.company + " application notes",
			"Your saved application matched the search.", [sourceLink("applications", item)]);
	}
	for (const sheet of workspace.sheets ?? []) {
		const hit = evidence.get("sheets:" + String(sheet._id));
		if (!hit) continue;
		const link = element("a", "text-link", sheet.title);
		link.href = "#sheets";
		add("Open study sheet " + sheet.title, "Matched your saved sheet or its problem titles.", [link]);
	}
	panel.append(steps.children.length ? steps : element("p", "tool-muted",
		"No matching records. Try a topic from your notes or select a round with linked practice problems."));
	return panel;
}

function structuredAnswer(fact, snapshot) {
	const panel = toolPanel("From your workspace");
	panel.append(element("p", "", fact.text));
	if (fact.note) panel.append(element("p", "tool-muted", fact.note));
	const citations = element("ul", "event-list");
	for (const source of fact.sources) {
		const item = snapshot[source.type]?.find(record => entryId(record) === source.id);
		if (!item) continue;
		const row = element("li");
		row.append(sourceLink(source.type, item));
		citations.append(row);
	}
	if (citations.children.length) panel.append(citations);
	return panel;
}

let closeBlinkModels = () => {};
let invalidateBlink = () => {};

function workspaceAssistant() {
	closeBlinkModels();
	const result = element("div", "assistant-results");
	const conversation = element("section", "conversation-history");
	conversation.setAttribute("aria-label", "Previous questions");
	let lastQuestion = "";
	invalidateBlink = () => {
		closeBlinkModels();
		if (!result.isConnected) return;
		submit.disabled = false;
		semantic.disabled = false;
		generation.disabled = false;
		cache.disabled = false;
		clearCache.disabled = false;
		stop.hidden = true;
		cache.checked = false;
		conversation.replaceChildren();
		result.replaceChildren(element("p", "form-error", "This workspace changed in another tab. Reload before using Blink."));
	};
	const panel = toolPanel("What are you preparing for?");
	const form = element("form", "tool-form");
	const query = control("Question or topic", "input", { placeholder: "What should I study before Friday’s interview?", maxLength: 300 });
	const select = control("Interview round", "select");
	const categories = element("fieldset", "blink-categories");
	categories.append(element("legend", "", "Sources to search"));
	for (const [key, label] of [["practice", "Practice and reviews"], ["applications", "Applications and interviews"], ["sheets", "Study sheets"]]) {
		const checkbox = element("input");
		checkbox.type = "checkbox";
		checkbox.checked = true;
		checkbox.value = key;
		const field = element("label", "semantic-toggle");
		field.append(checkbox, element("span", "", label));
		categories.append(field);
	}
	const semantic = element("input");
	semantic.type = "checkbox";
	const semanticLabel = element("label", "semantic-toggle");
	semanticLabel.append(semantic, element("span", "", "Use local semantic search"));
	const cache = element("input");
	cache.type = "checkbox";
	const cacheLabel = element("label", "semantic-toggle");
	cacheLabel.append(cache, element("span", "", "Cache derived embeddings on this device"));
	const cacheStatus = statusText("Optional. Cached vectors are tied to this sign-in session and are removed when you sign out or clear local data.");
	const clearCache = toolButton("Clear Blink vector data", async () => {
		try {
			await BlinkVectorStore.clear();
			cache.checked = false;
			cacheStatus.textContent = "Local vector data cleared.";
		} catch (error) {
			cacheStatus.textContent = error.message;
		}
	});
	const semanticStatus = statusText("Enabling downloads the Apache-2.0 MiniLM model (about 24 MB, plus runtime assets) from Hugging Face and a CDN. Your records stay on this device. Similarity is approximate; check linked records for relevance.");
	let embeddingWorker;
	let generationWorker;
	let graphWorker;
	let graphCancel;
	let generationCancel;
	let embeddingCancel;
	let generationId = 0;
	let requestVersion = 0;
	closeBlinkModels = () => {
		requestVersion++;
		graphWorker?.terminate();
		graphCancel?.();
		graphWorker = null;
		embeddingWorker?.terminate();
		embeddingCancel?.();
		embeddingWorker = null;
		generationWorker?.terminate();
		generationWorker = null;
		generationCancel?.();
	};
	let embeddingId = 0;
	function embeddingRequest(command, texts) {
		return new Promise((resolve, reject) => {
			const id = ++embeddingId;
			let settled = false;
			const finish = (error, value) => {
				if (settled) return;
				settled = true;
				clearTimeout(timeout);
				embeddingCancel = null;
				error ? reject(error) : resolve(value);
			};
			const timeout = setTimeout(() => { embeddingWorker?.terminate(); embeddingWorker = null; finish(new Error("Local model timed out.")); }, 180000);
			embeddingCancel = () => finish(new Error("Local model stopped."));
			embeddingWorker.onmessage = event => {
				if (event.data.id !== id) return;
				if (event.data.progress) {
					const progress = event.data.progress;
					if (progress.status === "progress" && Number.isFinite(progress.progress)) {
						semanticStatus.textContent = "Downloading " + (progress.file ?? "model") + " · " + Math.round(progress.progress) + "%";
					}
					return;
				}
				finish(event.data.error ? new Error(event.data.error) : null, event.data);
			};
			embeddingWorker.onerror = () => finish(new Error("Local model worker failed."));
			embeddingWorker.postMessage({ id, command, texts });
		});
	}
	semantic.addEventListener("change", async () => {
		if (!semantic.checked) {
			embeddingWorker?.terminate();
			embeddingWorker = null;
			semanticStatus.textContent = "Semantic search is off.";
			return;
		}
		semantic.disabled = true;
		submit.disabled = true;
		stop.hidden = false;
		try {
			embeddingWorker = new Worker("blink/embedding-worker.js", { type: "module" });
			await embeddingRequest("load");
			if (semantic.checked && semantic.isConnected) semanticStatus.textContent = "Local model ready. Searches up to 150 chunks. Similar matches may be unrelated; check their sources.";
			else { embeddingWorker?.terminate(); embeddingWorker = null; }
		} catch (error) {
			embeddingWorker?.terminate();
			embeddingWorker = null;
			semantic.checked = false;
			semanticStatus.textContent = error.message + " Standard search remains available.";
		} finally {
			semantic.disabled = false;
			submit.disabled = false;
			stop.hidden = true;
		}
	});
	const rounds = upcomingRounds(calendarKey(offsetDate(90)));
	select.input.append(new Option("Choose automatically", ""), ...rounds.map(({ item, round }, index) =>
		new Option(item.company + " · " + round.title + " · " + shortDate(round.date), String(index))));
	const submit = element("button", "button primary", "Find prep steps");
	submit.type = "submit";
	const generation = element("input");
	generation.type = "checkbox";
	const generationLabel = element("label", "semantic-toggle");
	generationLabel.append(generation, element("span", "", "Enable local AI excerpts (experimental)"));
	const generationStatus = statusText("Downloads the Apache-2.0 Qwen2.5 0.5B model (about 290 MB plus runtime files). Requires WebGPU and roughly 945 MB of graphics memory. Selected text stays on this device.");
	const removeModels = toolButton("Remove cached model files", async () => {
		if (!stop.hidden) stop.click();
		embeddingWorker?.terminate();
		embeddingWorker = null;
		generationWorker?.terminate();
		generationWorker = null;
		semantic.checked = false;
		generation.checked = false;
		try {
			if (!window.caches) throw new Error("Browser cache controls are unavailable.");
			let removed = 0;
			for (const name of await caches.keys()) {
				const modelCache = await caches.open(name);
				for (const request of await modelCache.keys()) {
					const url = request.url.toLowerCase();
					if (url.includes("xenova/all-minilm-l6-v2") || url.includes("qwen2.5-0.5b-instruct-q4f16_1-mlc")
						|| url.includes("qwen2-0.5b-instruct-q4f16_1_cs1k-webgpu.wasm")) {
						if (await modelCache.delete(request)) removed++;
					}
				}
			}
			await BlinkVectorStore.clear();
			cache.checked = false;
			semanticStatus.textContent = removed + " cached model files removed. Runtime files may remain in the browser cache.";
			generationStatus.textContent = "Local AI is off.";
		} catch {
			semanticStatus.textContent = "Could not clear model files. Use your browser's site data settings.";
		}
	});
	const sendGeneration = (command, messages) => new Promise((resolve, reject) => {
		const id = ++generationId;
		const worker = generationWorker;
		let settled = false;
		const finish = (error, value) => {
			if (settled) return;
			settled = true;
			clearTimeout(timeout);
			generationCancel = null;
			error ? reject(error) : resolve(value);
		};
		const timeout = setTimeout(() => finish(new Error("Local AI timed out.")), 180000);
		generationCancel = () => finish(new Error("Local AI stopped."));
		worker.onmessage = event => {
			if (event.data.id !== id) return;
			if (event.data.progress !== undefined && !event.data.ready) {
				generationStatus.textContent = event.data.text || "Loading local AI…";
				return;
			}
			finish(event.data.error ? new Error(event.data.error) : null, event.data);
		};
		worker.onerror = () => finish(new Error("Local AI worker failed."));
		worker.postMessage({ id, command, messages });
	});
	generation.addEventListener("change", async () => {
		if (!generation.checked) {
			generationCancel?.();
			generationWorker?.terminate();
			generationWorker = null;
			generationStatus.textContent = "Local AI is off.";
			return;
		}
		generation.disabled = true;
		submit.disabled = true;
		stop.hidden = false;
		try {
			if (!navigator.gpu || !await navigator.gpu.requestAdapter()) throw new Error("WebGPU is unavailable.");
			generationWorker = new Worker("blink/generation-worker.js", { type: "module" });
			await sendGeneration("load");
			if (generation.isConnected && generation.checked) generationStatus.textContent = "Local AI ready. It selects exact excerpts from retrieved records.";
			else { generationWorker?.terminate(); generationWorker = null; }
		} catch (error) {
			generationWorker?.terminate();
			generationWorker = null;
			generation.checked = false;
			generationStatus.textContent = error.message + " Standard search remains available.";
		} finally {
			generation.disabled = false;
			submit.disabled = false;
			stop.hidden = true;
		}
	});
	const stop = toolButton("Stop", () => {
		requestVersion++;
		graphWorker?.terminate();
		graphCancel?.();
		graphWorker = null;
		embeddingWorker?.terminate();
		embeddingCancel?.();
		embeddingWorker = null;
		semantic.checked = false;
		semanticStatus.textContent = "Semantic search stopped.";
		generationCancel?.();
		generationWorker?.terminate();
		generationWorker = null;
		generation.checked = false;
		generationStatus.textContent = "Local AI stopped.";
		submit.disabled = false;
		semantic.disabled = false;
		generation.disabled = false;
		cache.disabled = false;
		clearCache.disabled = false;
		stop.hidden = true;
	});
	stop.hidden = true;
	categories.addEventListener("change", async () => {
		if (!stop.hidden) stop.click();
		result.replaceChildren();
		conversation.replaceChildren();
		lastQuestion = "";
		if (cache.checked) {
			submit.disabled = true;
			try {
				await BlinkVectorStore.clear();
				cacheStatus.textContent = "Cached vectors cleared after changing sources.";
			} catch (error) {
				cache.checked = false;
				cacheStatus.textContent = error.message;
			} finally {
				submit.disabled = false;
			}
		}
	});
	const copyAnswer = toolButton("Copy current answer", async () => {
		if (!result.innerText.trim()) return;
		try { await navigator.clipboard.writeText(result.innerText.trim()); announce("Answer copied."); }
		catch { announce("Could not copy the answer."); }
	});
	const newConversation = toolButton("New conversation", () => {
		if (!stop.hidden) stop.click();
		conversation.replaceChildren();
		result.replaceChildren();
		lastQuestion = "";
		query.input.value = "";
		query.input.focus();
	});
	form.append(query.label, select.label, categories, semanticLabel, semanticStatus, cacheLabel, cacheStatus, clearCache,
		generationLabel, generationStatus, removeModels, submit, stop, copyAnswer, newConversation);
	form.addEventListener("submit", async event => {
		event.preventDefault();
		if (workspaceChangedElsewhere) {
			invalidateBlink();
			return;
		}
		if (!demo && localStorage.getItem("token") !== workspaceToken) {
			closeBlinkModels();
			data = undefined;
			location.replace("login.html");
			return;
		}
		const previousQuestion = lastQuestion;
		const version = ++requestVersion;
		graphWorker?.terminate();
		if (result.children.length && lastQuestion) {
			const entry = element("details", "conversation-entry");
			entry.append(element("summary", "", lastQuestion));
			while (result.firstChild) entry.append(result.firstChild);
			conversation.prepend(entry);
			while (conversation.children.length > 10) conversation.lastChild.remove();
		}
		lastQuestion = query.input.value.trim();
		submit.disabled = true;
		semantic.disabled = true;
		generation.disabled = true;
		cache.disabled = true;
		clearCache.disabled = true;
		stop.hidden = false;
		const text = query.input.value.toLowerCase();
		const weekday = text.match(/\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/)?.[0];
		const matchingDay = weekday && rounds.find(({ round }) =>
			new Date(round.date + "T12:00:00Z").toLocaleDateString("en", { weekday: "long", timeZone: "UTC" }).toLowerCase() === weekday);
		const matchingName = rounds.find(({ item, round }) => [item.company, round.title].some(value =>
			value && text.includes(value.toLowerCase())));
		const asksAboutInterview = /\b(interview|round|screen)\b/.test(text);
		const selectedCategories = new Set([...categories.querySelectorAll("input:checked")].map(input => input.value));
		if (!selectedCategories.size) {
			result.replaceChildren(element("p", "form-error", "Select at least one source category."));
			submit.disabled = false; semantic.disabled = false; generation.disabled = false; cache.disabled = false; clearCache.disabled = false; stop.hidden = true;
			return;
		}
		if (/\b(how many|count|number of)\b/i.test(text) && /\b(problem|problems|solved)\b/i.test(text)
			&& !selectedCategories.has("practice")) {
			result.replaceChildren(element("p", "tool-muted", "Include practice and reviews to count problems."));
			submit.disabled = false; semantic.disabled = false; generation.disabled = false; cache.disabled = false; clearCache.disabled = false; stop.hidden = true;
			return;
		}
		const target = !selectedCategories.has("applications") ? undefined : select.input.value !== "" ? rounds[Number(select.input.value)]
			: matchingName || matchingDay || (asksAboutInterview ? rounds[0] : undefined);
		const enteredQuestion = query.input.value.trim();
		const question = previousQuestion && /^(and\b|what about\b|how about\b|those\b|them\b)/i.test(enteredQuestion)
			? previousQuestion + " " + enteredQuestion : enteredQuestion;
		const snapshot = data;
		const scoped = Object.fromEntries(["practice", "applications", "sheets"].map(kind =>
			[kind, selectedCategories.has(kind) ? snapshot[kind] ?? [] : []]));
		let generating = false;
		let freshnessFailure = false;
		async function verifySourcesAreCurrent() {
			try {
				const kinds = [...selectedCategories];
				let current;
				if (demo) {
					current = JSON.parse(localStorage.getItem(demoKey) || "null");
				} else {
					const records = await Promise.all(kinds.map(kind => devtrackLoadCollection(kind)));
					current = Object.fromEntries(kinds.map((kind, index) => [kind, records[index]]));
				}
				const ordered = records => [...records].sort((a, b) => entryId(a).localeCompare(entryId(b)));
				if (!current || data !== snapshot || (!demo && localStorage.getItem("token") !== workspaceToken)
					|| kinds.some(kind => !Array.isArray(current[kind])
						|| JSON.stringify(ordered(current[kind])) !== JSON.stringify(ordered(snapshot[kind] ?? [])))) {
					throw new Error("Workspace changed.");
				}
			} catch (error) {
				freshnessFailure = true;
				throw error;
			}
		}
		try {
			const requestGraph = payload => new Promise((resolve, reject) => {
				graphWorker?.terminate();
				const worker = new Worker("blink/graph-worker.js");
				graphWorker = worker;
				const timeout = setTimeout(() => { worker.terminate(); reject(new Error("Search timed out")); }, 5000);
				graphCancel = () => { clearTimeout(timeout); worker.terminate(); reject(new Error("Search stopped.")); };
				worker.onmessage = message => {
					clearTimeout(timeout);
					if (message.data.error) reject(new Error(message.data.error));
					else resolve(message.data);
				};
				worker.onerror = () => { clearTimeout(timeout); reject(new Error("Search unavailable")); };
				worker.postMessage(payload);
			});
			const basePayload = { id: version, query: question, documents: BlinkRetrieval.documents(scoped),
				workspace: { practice: scoped.practice, applications: scoped.applications }, today: calendarKey(offsetDate()) };
			let resultData = await requestGraph({ ...basePayload, generationReady: Boolean(generation.checked && generationWorker) });
			let hits = resultData.hits ?? [];
			if (!resultData.facts && semantic.checked && embeddingWorker && question.trim()) {
				const docs = BlinkRetrieval.selectForEmbedding(BlinkRetrieval.documents(scoped), 150);
				const vectors = Array(docs.length).fill(null);
				const queryVector = (await embeddingRequest("embed", [question])).vectors[0];
				let scope, hashes;
				if (cache.checked) {
					scope = await BlinkVectorStore.scopeFor(workspaceToken, demo);
					if (version !== requestVersion || data !== snapshot || (!demo && localStorage.getItem("token") !== workspaceToken)) throw new Error("Workspace changed.");
					await BlinkVectorStore.initialize(scope);
					hashes = await Promise.all(docs.map(doc => BlinkVectorStore.fingerprint(doc.content)));
					const cached = await BlinkVectorStore.load(scope, hashes);
					cached.forEach((vector, index) => { vectors[index] = vector; });
				}
				const missing = docs.map((_, index) => index).filter(index => !vectors[index]);
				for (let offset = 0; offset < missing.length; offset += 8) {
					if (version !== requestVersion || data !== snapshot || (!demo && localStorage.getItem("token") !== workspaceToken)) throw new Error("Workspace changed.");
					const indices = missing.slice(offset, offset + 8);
					semanticStatus.textContent = "Indexing " + Math.min(offset + indices.length, missing.length) + " of " + missing.length + " new chunks…";
					const batch = await embeddingRequest("embed", indices.map(index => docs[index].content));
					if (version !== requestVersion || data !== snapshot || (!demo && localStorage.getItem("token") !== workspaceToken)) throw new Error("Workspace changed.");
					indices.forEach((index, position) => { vectors[index] = batch.vectors[position]; });
					if (scope) await BlinkVectorStore.save(scope, indices.map(index => ({ hash: hashes[index], vector: vectors[index] })));
				}
				if (scope) await BlinkVectorStore.prune(scope, hashes);
				semanticStatus.textContent = "Local semantic search ready. " + docs.length + " chunks searched. Similar matches may be unrelated; check their sources.";
				const semanticHits = BlinkRetrieval.uniqueRecords(docs.map((doc, index) => ({
					...doc, similarity: vectors[index].reduce((sum, value, i) => sum + value * queryVector[i], 0)
				})).filter(hit => hit.similarity >= .35).sort((a, b) => b.similarity - a.similarity), 10);
				// Keep ranking fusion and evidence checks inside the bounded graph.
				resultData = await requestGraph({
					...basePayload, semanticHits,
					generationReady: Boolean(generation.checked && generationWorker)
				});
				hits = resultData.hits ?? [];
			}
			await verifySourcesAreCurrent();
			if (version === requestVersion && data === snapshot && (demo || localStorage.getItem("token") === workspaceToken) && result.isConnected) {
				const fact = resultData.facts;
				const excludedCount = fact && /\b(problem|problems|solved)\b/i.test(question) && !selectedCategories.has("practice");
				const excludedApplications = fact && /\b(application|applications|interview|round|follow.?up)\b/i.test(question) && !selectedCategories.has("applications");
				const output = excludedCount || excludedApplications
					? element("p", "tool-muted", "Include the relevant source category to answer this question.")
					: fact ? structuredAnswer(fact, scoped) : assistantResults(question, target, hits, scoped);
				result.replaceChildren(output);
				animateWorkspace(result);
			}
			if (!resultData.facts && generation.checked && generationWorker && hits.length) {
				const sources = hits.filter(hit => ["practice", "applications"].includes(hit.type)
					&& scoped[hit.type].some(item => entryId(item) === hit.id)).slice(0, 5)
					.map(hit => ({ ...hit, content: hit.content.slice(0, 500) }));
				if (sources.length) {
					generating = true;
					generationStatus.textContent = "Selecting cited excerpts locally…";
					const request = BlinkWorkflow.buildGenerationMessages(question, sources);
					const response = await sendGeneration("generate", request.messages);
					const extracts = BlinkFacts.validateExtractive(response.text, request.sources);
					await verifySourcesAreCurrent();
					if (version === requestVersion && data === snapshot && (demo || localStorage.getItem("token") === workspaceToken) && result.isConnected) {
						if (extracts) {
							const panel = toolPanel("Local AI-selected excerpts");
							for (const extract of extracts) {
								const item = snapshot[extract.source.type].find(record => entryId(record) === extract.source.id);
								if (!item) continue;
								panel.append(element("blockquote", "", extract.quote), sourceLink(extract.source.type, item));
							}
							result.append(panel);
							generationStatus.textContent = "Local excerpts are linked to their saved sources.";
						} else generationStatus.textContent = "The local model did not return valid source excerpts. The rule-based result is shown.";
					}
				}
			}
			if (!resultData.facts && generation.checked && !hits.length && version === requestVersion) {
				generationStatus.textContent = "No matching sources were found, so no local AI excerpts were requested.";
			}
		} catch {
			if (version === requestVersion && data === snapshot && (demo || localStorage.getItem("token") === workspaceToken) && result.isConnected) {
				if (!freshnessFailure) {
					try { await verifySourcesAreCurrent(); } catch { /* Report the verification failure below. */ }
				}
				if (version !== requestVersion || data !== snapshot || !result.isConnected) return;
				if (freshnessFailure) {
					if (cache.checked) {
						try {
							await BlinkVectorStore.clear();
							cacheStatus.textContent = "Cached vectors cleared because the workspace could not be verified.";
						} catch {
							cacheStatus.textContent = "Could not clear cached vectors. Use Clear Blink vector data and try again.";
						}
						cache.checked = false;
					}
					if (version !== requestVersion || data !== snapshot || !result.isConnected) return;
					if (generating) generationStatus.textContent = "Local excerpts were discarded because the source records could not be verified.";
					result.replaceChildren(element("p", "form-error", "Blink could not verify that these records are current. Reload the workspace and try again."));
					return;
				} else if (generating) {
					generation.checked = false;
					generationWorker?.terminate();
					generationWorker = null;
					generationStatus.textContent = "Local AI could not finish. The rule-based result is shown.";
				} else if (semantic.checked) {
					semantic.checked = false;
					embeddingWorker?.terminate();
					embeddingWorker = null;
					semanticStatus.textContent = "Local semantic search failed. Showing standard search results.";
				}
				result.replaceChildren(BlinkFacts.answer(question, scoped, calendarKey(offsetDate()))
					? structuredAnswer(BlinkFacts.answer(question, scoped, calendarKey(offsetDate())), scoped)
					: assistantResults(question, target, undefined, scoped));
			}
		} finally {
			if (version === requestVersion) {
				graphWorker?.terminate(); graphWorker = null; graphCancel = null;
				submit.disabled = false; semantic.disabled = false; generation.disabled = false; cache.disabled = false; clearCache.disabled = false; stop.hidden = true;
			}
		}
	});
	panel.append(element("p", "tool-muted", "Matches your saved notes, interview details and review history. Runs inside DevTrack without an API key."),
		form);
	const shortcuts = toolPanel("Plan your practice");
	const minutes = control("Minutes available per day", "select");
	for (const value of [15, 30, 60, 120]) minutes.input.append(new Option(value + " minutes", String(value)));
	minutes.input.value = "60";
	const days = control("Plan length", "select");
	for (const value of [1, 3, 7, 14, 30]) days.input.append(new Option(value + (value === 1 ? " day" : " days"), String(value)));
	days.input.value = "7";
	const topic = control("Topic filter (optional)", "input", { maxLength: 80, placeholder: "e.g. graphs" });
	const sheetChoice = control("Study sheet", "select");
	sheetChoice.input.append(new Option("All practice problems", ""), ...(data.sheets ?? []).map(sheet => new Option(sheet.title, String(sheet._id))));
	const difficultyChoice = control("Difficulty", "select");
	difficultyChoice.input.append(new Option("All difficulties", ""), ...difficulties.map(level => new Option(level, level)));
	const targetChoice = control("Target interview", "select");
	targetChoice.input.append(new Option("Any interview", ""), ...rounds.map(({ item, round }, index) =>
		new Option(item.company + " · " + round.title + " · " + shortDate(round.date), String(index))));
	shortcuts.append(minutes.label, days.label, topic.label, sheetChoice.label, difficultyChoice.label, targetChoice.label,
		toolButton("Show daily briefing", () => {
			result.replaceChildren(blinkBriefing(Number(minutes.input.value)));
			animateWorkspace(result);
		}),
		toolButton("Preview study plan", () => {
			result.replaceChildren(blinkPlanner(Number(days.input.value), Number(minutes.input.value), topic.input.value, {
				sheetId: sheetChoice.input.value,
				difficulty: difficultyChoice.input.value,
				target: targetChoice.input.value === "" ? undefined : rounds[Number(targetChoice.input.value)]
			}));
			animateWorkspace(result);
		}),
		toolButton("Find recurring mistakes", () => {
			result.replaceChildren(blinkMistakes());
			animateWorkspace(result);
		}),
		toolButton("Open revision queue", () => {
			result.replaceChildren(blinkRevisionQueue());
			animateWorkspace(result);
		}),
		toolButton("Review application activity", () => {
			result.replaceChildren(blinkApplicationActivity());
			animateWorkspace(result);
		}),
		toolButton("Review note flashcards", () => {
			result.replaceChildren(blinkFlashcards());
			animateWorkspace(result);
		}),
		toolButton("Start practice interview", () => {
			result.replaceChildren(blinkMockInterview());
			animateWorkspace(result);
		}),
		toolButton("Analyze job description", () => {
			const chosen = select.input.value !== "" ? rounds[Number(select.input.value)] : rounds[0];
			result.replaceChildren(blinkJobDescription(chosen?.item));
			animateWorkspace(result);
		}),
		toolButton("Preview interview checklist", () => {
			const chosen = select.input.value !== "" ? rounds[Number(select.input.value)] : rounds[0];
			result.replaceChildren(blinkChecklistProposal(chosen));
			animateWorkspace(result);
		}),
		toolButton("Review a past interview", () => {
			result.replaceChildren(blinkRetrospective());
			animateWorkspace(result);
		}),
		toolButton("Draft a follow-up", () => {
			const chosen = select.input.value !== "" ? rounds[Number(select.input.value)] : rounds[0];
			result.replaceChildren(blinkFollowUp(chosen?.item));
			animateWorkspace(result);
		}));
	return [panel, shortcuts, result, conversation];
}

function blinkRetrospective() {
	const panel = toolPanel("Interview retrospective");
	const today = calendarKey(offsetDate());
	const rounds = (data.applications ?? []).flatMap(item => (item.rounds ?? [])
		.filter(round => round.date && round.date <= today).map(round => ({ item, round })))
		.sort((a, b) => b.round.date.localeCompare(a.round.date));
	if (!rounds.length) {
		panel.append(element("p", "tool-muted", "Add a past interview round to an application to review it here."));
		return panel;
	}
	const choice = control("Past interview", "select");
	choice.input.append(...rounds.map(({ item, round }, index) =>
		new Option(item.company + " · " + round.title + " · " + shortDate(round.date), String(index))));
	const fields = ["Questions asked", "Topics covered", "Difficulties encountered", "Areas for improvement"]
		.map(caption => ({ caption, ...control(caption, "textarea", { maxLength: 1000 }) }));
	const preview = element("div", "retrospective-preview");
	const status = statusText();
	panel.append(element("p", "tool-muted", "Write what happened, then preview related practice and choose any follow-up tasks before saving."),
		choice.label, ...fields.map(field => field.label));
	const show = toolButton("Preview retrospective", () => {
		preview.replaceChildren();
		status.textContent = "";
		if (workspaceChangedElsewhere) { status.textContent = "Reload the workspace before saving a retrospective."; return; }
		const selected = rounds[Number(choice.input.value)];
		const parts = fields.map(field => ({ label: field.caption, value: field.input.value.trim() })).filter(field => field.value);
		if (!parts.length) { status.textContent = "Add at least one retrospective note."; return; }
		const note = "Retrospective (" + today + ")\n" + parts.map(field => field.label + ": " + field.value).join("\n");
		const allNotes = [selected.round.notes?.trim(), note].filter(Boolean).join("\n\n");
		if (allNotes.length > 4000) { status.textContent = "The existing round notes and retrospective exceed 4,000 characters."; return; }
		preview.append(element("h3", "", "Notes to append"), element("p", "", note), sourceLink("applications", selected.item));
		const docs = BlinkRetrieval.documents({ practice: data.practice });
		const hits = BlinkRetrieval.search(parts.map(field => field.value).join(" "), docs, 5);
		const choices = [];
		if (hits.length) preview.append(element("h3", "", "Related practice and optional follow-up tasks"));
		for (const hit of hits) {
			const problem = data.practice.find(item => entryId(item) === hit.id);
			if (!problem) continue;
			const checkbox = element("input"); checkbox.type = "checkbox";
			const text = ("Review " + problem.problem).slice(0, 180);
			const label = element("label", "semantic-toggle");
			label.append(checkbox, element("span", "", text));
			const row = element("div", "proposal-row");
			row.append(label, sourceLink("practice", problem));
			preview.append(row);
			choices.push({ checkbox, problem, text });
		}
		if (!hits.length) preview.append(element("p", "tool-muted", "No saved practice records matched these notes."));
		const save = toolButton("Save retrospective and selected tasks", async () => {
			save.disabled = true;
			try {
				if (workspaceChangedElsewhere) throw new Error("The workspace changed in another tab. Reload and review again.");
				const [applications, practice] = demo ? [data.applications, data.practice] : await Promise.all([
					devtrackLoadCollection("applications"), devtrackLoadCollection("practice")
				]);
				const current = applications.find(item => entryId(item) === entryId(selected.item));
				const target = current?.rounds?.find(round => String(round._id) === String(selected.round._id));
				if (!target || (demo ? JSON.stringify(current) !== JSON.stringify(selected.item) : current.__v !== selected.item.__v)) {
					throw new Error("This interview changed. Reload and review the retrospective again.");
				}
				const requested = choices.filter(item => item.checkbox.checked);
				if (requested.some(item => !practice.some(problem => entryId(problem) === entryId(item.problem)
					&& problem.problem === item.problem.problem))) {
					throw new Error("A selected practice problem changed or is no longer available. Reload and review again.");
				}
				const existing = new Set((target.tasks ?? []).map(task => task.text.trim().toLowerCase()));
				const additions = requested.filter(item => !existing.has(item.text.toLowerCase())).map(item => ({ text: item.text, done: false }));
				if ((target.tasks?.length ?? 0) + additions.length > 30) throw new Error("An interview can contain up to 30 checklist tasks.");
				const updatedRounds = current.rounds.map(round => ({
					_id: round._id, title: round.title, date: round.date ?? "", notes: String(round._id) === String(target._id) ? allNotes : round.notes ?? "",
					problemIds: round.problemIds ?? [], tasks: String(round._id) === String(target._id) ? [...(round.tasks ?? []), ...additions] : round.tasks ?? []
				}));
				const updated = await writeEntry("applications", current, { rounds: updatedRounds, ...(!demo && { roundVersion: current.__v }) });
				updateDataset("applications", updated);
				status.textContent = "Retrospective saved with " + additions.length + (additions.length === 1 ? " task." : " tasks.");
				announce("Interview retrospective saved.");
			} catch (error) { status.textContent = error.message; save.disabled = false; }
		}, true);
		preview.append(save);
	});
	panel.append(show, preview, status);
	return panel;
}

function parseCsv(text) {
	if (text.length > 1000000) throw new Error("CSV must be smaller than 1 MB.");
	const rows = [];
	let row = [];
	let cell = "";
	let quoted = false;
	let ended = false;
	const pushCell = () => {
		row.push(cell);
		cell = "";
		ended = false;
	};
	const pushRow = () => {
		pushCell();
		if (row.some(value => value.trim())) rows.push(row);
		row = [];
		if (rows.length > 501) throw new Error("Import up to 500 rows at a time.");
	};
	const input = text.replace(/^\uFEFF/, "");
	for (let i = 0; i < input.length; i++) {
		const ch = input[i];
		if (quoted) {
			if (ch === '"' && input[i + 1] === '"') { cell += ch; i++; }
			else if (ch === '"') { quoted = false; ended = true; }
			else cell += ch;
		} else if (ch === ",") pushCell();
		else if (ch === "\n" || ch === "\r") {
			pushRow();
			if (ch === "\r" && input[i + 1] === "\n") i++;
		} else if (ch === '"' && !cell && !ended) quoted = true;
		else if (ended || ch === '"') throw new Error("Check quotation marks in the CSV.");
		else cell += ch;
	}
	if (quoted) throw new Error("The CSV ends inside a quoted field.");
	pushRow();
	if (rows.length < 2) throw new Error("Include column headers and at least one data row.");
	if (rows[0].length > 40) throw new Error("Import up to 40 columns at a time.");
	return rows;
}

const importFields = {
	practice: [["problem", "Problem", true], ["platform", "Platform", true], ["difficulty", "Difficulty"], ["state", "Status"],
		["tags", "Tags"], ["reviewOn", "Review date"], ["url", "URL"], ["notes", "Notes"]],
	applications: [["company", "Company", true], ["role", "Role", true], ["status", "Stage"], ["followUpOn", "Follow-up date"],
		["url", "URL"], ["notes", "Notes"], ["description", "Job description"]]
};

function duplicateKey(kind, item) {
	const fields = kind === "practice" ? [item.problem, item.platform] : [item.company, item.role];
	return fields.map(value => value.trim().toLowerCase().replace(/\s+/g, " ")).join("\u0000");
}

function validateImport(kind, item) {
	const limits = { problem: 200, platform: 80, company: 120, role: 120, notes: 4000, description: 4000, url: 2048 };
	for (const [key, label, required] of importFields[kind]) {
		if (required && !item[key]) throw new Error(label + " is required.");
		if (limits[key] && item[key]?.length > limits[key]) throw new Error(label + " is too long.");
	}
	if (item.url && (!URL.canParse(item.url) || !["http:", "https:"].includes(new URL(item.url).protocol))) {
		throw new Error("Use an HTTP or HTTPS link.");
	}
	const date = item.reviewOn ?? item.followUpOn;
	if (date) {
		const instant = new Date(date + "T12:00:00Z");
		if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(+instant) || instant.toISOString().slice(0, 10) !== date) {
			throw new Error("Use dates in YYYY-MM-DD format.");
		}
	}
	if (kind === "practice") {
		item.state = states.find(value => value.toLowerCase() === (item.state || "to do").toLowerCase());
		item.difficulty = difficulties.find(value => value.toLowerCase() === (item.difficulty || "medium").toLowerCase());
		item.tags = [...new Set((item.tags ?? "").split(",").map(tag => tag.trim()).filter(Boolean))];
		if (!item.state || !item.difficulty) throw new Error("Choose a valid status and difficulty.");
		if (item.tags.length > 8 || item.tags.some(tag => tag.length > 40)) throw new Error("Use up to 8 tags of 40 characters.");
	} else {
		item.status = stages.find(value => value.toLowerCase() === (item.status || "saved").toLowerCase());
		if (!item.status) throw new Error("Choose a valid stage.");
	}
}

function workspaceImport() {
	const panel = toolPanel("Choose spreadsheet data");
	const kind = control("Import into", "select");
	kind.input.append(new Option("Practice", "practice"), new Option("Applications", "applications"));
	const file = control("Upload CSV", "input", { type: "file", accept: ".csv,text/csv" });
	const input = control("Or paste CSV", "textarea", { placeholder: "Problem,Platform,Difficulty\nBinary Search,LeetCode,Easy" });
	const mapping = element("div", "import-map");
	const preview = element("div", "import-preview");
	const status = statusText();
	let rows = [];
	let generation = 0;
	const invalidate = () => {
		generation++;
		mapping.hidden = true;
		preview.hidden = true;
	};
	const review = () => {
		const current = kind.input.value;
		const columns = [...mapping.querySelectorAll("select")];
		const names = importFields[current];
		const seen = new Set(data[current].map(item => duplicateKey(current, item)));
		const ready = [];
		const header = element("h3", "", "Import preview");
		preview.replaceChildren(header);
		preview.hidden = false;
		const table = element("ul", "event-list import-rows");
		for (const [index, row] of rows.slice(1).entries()) {
			const item = Object.fromEntries(names.flatMap(([key], offset) => {
				const column = columns[offset].value;
				return column === "" ? [] : [[key, (row[Number(column)] ?? "").trim()]];
			}));
			let reason = "Ready";
			try {
				validateImport(current, item);
				const key = duplicateKey(current, item);
				if (seen.has(key)) reason = "Duplicate";
				else { seen.add(key); ready.push(item); }
			} catch (error) {
				reason = error.message;
			}
			const li = element("li");
			li.append(element("strong", "", "Row " + (index + 2) + (item.problem || item.company ? " · " + (item.problem || item.company) : "")),
				element("span", "badge", reason));
			table.append(li);
		}
		const confirm = toolButton("Import " + ready.length + (ready.length === 1 ? " entry" : " entries"), async () => {
			confirm.disabled = true;
			parse.disabled = true;
			for (const control of panel.querySelectorAll("select,input,textarea")) control.disabled = true;
			let saved = 0;
			let duplicates = 0;
			const errors = [];
			try {
				const latest = demo ? data[current] : await devtrackLoadCollection(current);
				const keys = new Set(latest.map(item => duplicateKey(current, item)));
				for (const item of ready) {
					const key = duplicateKey(current, item);
					if (keys.has(key)) { duplicates++; continue; }
					try {
						const entry = await writeEntry(current, null, item);
						updateDataset(current, entry);
						keys.add(key);
						saved++;
					} catch (error) {
						errors.push((item.problem || item.company) + ": " + error.message);
					}
				}
				status.textContent = saved + " imported. " + duplicates + " newly detected duplicates. " + errors.length + " failed.";
			} catch (error) {
				status.textContent = "Import could not start. " + error.message;
				confirm.disabled = false;
			} finally {
				parse.disabled = false;
				for (const control of panel.querySelectorAll("select,input,textarea")) control.disabled = false;
			}
			for (const message of errors) preview.append(element("p", "form-error", message));
			if (errors.length) preview.append(toolButton("Review remaining rows", review));
		}, true);
		confirm.disabled = !ready.length;
		preview.append(element("p", "tool-muted", ready.length + " of " + (rows.length - 1) + " rows ready."), table, confirm);
	};
	const parse = toolButton("Map columns", () => {
		try {
			rows = parseCsv(input.input.value);
			const columns = rows[0];
			const normalized = value => value.toLowerCase().replace(/[^a-z]/g, "");
			mapping.replaceChildren(element("h3", "", "Match columns"));
			for (const [key, label, required] of importFields[kind.input.value]) {
				const field = control(label + (required ? " (required)" : ""), "select");
				field.input.append(new Option("Skip", ""), ...columns.map((column, index) =>
					new Option(column.trim() || "Column " + (index + 1), String(index))));
				const match = columns.findIndex(column => [normalized(label), normalized(key)].includes(normalized(column)));
				if (match >= 0) field.input.value = String(match);
				field.input.addEventListener("change", () => { preview.hidden = true; });
				mapping.append(field.label);
			}
			mapping.append(toolButton("Review rows", review));
			mapping.hidden = false;
			preview.hidden = true;
			status.textContent = "";
		} catch (error) {
			invalidate();
			status.textContent = error.message;
		}
	}, true);
	file.input.addEventListener("change", async () => {
		invalidate();
		const version = generation;
		const selected = file.input.files[0];
		if (!selected) return;
		if (selected.size > 1000000) { status.textContent = "CSV must be smaller than 1 MB."; return; }
		try {
			const text = await selected.text();
			if (version === generation) { input.input.value = text; status.textContent = ""; }
		} catch {
			status.textContent = "Could not read this file.";
		}
	});
	kind.input.addEventListener("change", invalidate);
	input.input.addEventListener("input", invalidate);
	mapping.hidden = true;
	preview.hidden = true;
	panel.append(element("p", "tool-muted", "Use a comma-separated file with a header row. Existing matches by name and platform, or company and role, are skipped."),
		kind.label, file.label, input.label, parse, status, mapping, preview);
	return [panel, workspaceJsonImport()];
}

function workspaceJsonImport() {
	const panel = toolPanel("Restore workspace JSON");
	const file = control("Upload workspace JSON", "input", { type: "file", accept: ".json,application/json" });
	const input = control("Or paste workspace JSON", "textarea", {
		placeholder: '{"format":"devtrack-workspace","version":1,"records":{"practice":[]}}'
	});
	const preview = element("div", "import-preview");
	const status = statusText();
	const names = { practice: "problems", applications: "applications", sheets: "study sheets" };
	const singular = { practice: "problem", applications: "application", sheets: "study sheet" };
	let payload = null;
	let planning = null;
	let generation = 0;

	const reportList = report => {
		const list = element("ul", "event-list import-rows");
		for (const kind of DevTrackImport.collections) {
			const imported = report.imported?.[kind] ?? 0;
			const duplicates = report.duplicates?.[kind] ?? 0;
			const row = element("li");
			row.append(element("strong", "", imported + " " + (imported === 1 ? singular[kind] : names[kind]) + " imported"),
				element("span", "badge", duplicates + (duplicates === 1 ? " duplicate" : " duplicates")));
			list.append(row);
		}
		for (const item of report.rejected ?? []) {
			const row = element("li");
			row.append(element("strong", "", (singular[item.kind] ?? item.kind) + " " + item.index + " · " + item.label),
				element("span", "badge", "Rejected"), element("span", "tool-muted", item.reason));
			list.append(row);
		}
		if (report.droppedLinks) {
			list.append(element("li", "", report.droppedLinks + (report.droppedLinks === 1
				? " unavailable linked problem was removed." : " unavailable linked problems were removed.")));
		}
		return list;
	};

	const setDisabled = disabled => {
		for (const node of panel.querySelectorAll("input,textarea,button")) node.disabled = disabled;
	};
	const invalidate = () => {
		generation++;
		payload = null;
		planning = null;
		preview.hidden = true;
		preview.replaceChildren();
	};
	const review = () => {
		try {
			payload = DevTrackImport.parseWorkspaceText(input.input.value);
			planning = DevTrackImport.planWorkspaceImport(payload, data);
			const summary = DevTrackImport.summarize(planning);
			const ready = DevTrackImport.collections.reduce((total, kind) => total + summary[kind].ready, 0);
			preview.replaceChildren(element("h3", "", "Import preview"));
			const counts = element("ul", "event-list import-rows");
			for (const kind of DevTrackImport.collections) {
				const row = element("li");
				row.append(element("strong", "", names[kind]), element("span", "badge",
					summary[kind].ready + " ready · " + summary[kind].duplicates + " duplicate · " + summary[kind].rejected + " rejected"));
				counts.append(row);
			}
			preview.append(counts);
			const rejected = DevTrackImport.collections.flatMap(kind =>
				planning.collections[kind].rejected.map(item => ({ kind, ...item })));
			if (rejected.length) {
				const list = element("ul", "event-list import-rows");
				for (const item of rejected.slice(0, 20)) {
					const row = element("li");
					row.append(element("strong", "", (singular[item.kind] ?? item.kind) + " " + item.index + " · " + item.label),
						element("span", "badge", "Rejected"), element("span", "tool-muted", item.reason));
					list.append(row);
				}
				if (rejected.length > 20) list.append(element("li", "", "+ " + (rejected.length - 20) + " more rejected records."));
				preview.append(element("h3", "", "Rejected before import"), list);
			}
			preview.append(element("p", "tool-muted", demo
				? "Demo import saves the accepted records in this browser. Existing matches are skipped."
				: "The server rechecks duplicates and validates every record during import. Existing matches are skipped."));
			const confirm = toolButton("Import " + ready + (ready === 1 ? " record" : " records"), async () => {
				setDisabled(true);
				confirm.disabled = true;
				status.textContent = "";
				try {
					let report;
					if (demo) {
						report = DevTrackImport.applyPlan(planning, data, {
							newId: () => crypto.randomUUID(),
							now: new Date(),
							initialTimeline: (record, nowIso) => prepRules.timelineEvents(null, record, nowIso)
						});
						data = report.data;
						localStorage.setItem(demoKey, JSON.stringify(data));
						clearChangedWorkspaceVectors();
					} else {
						report = await devtrackRequest("/api/v1/account/import", { method: "POST", authenticated: true, body: payload });
						const [practice, applications, sheets] = await Promise.all([
							devtrackLoadCollection("practice"), devtrackLoadCollection("applications"), devtrackLoadCollection("sheets")
						]);
						data = { practice, applications, sheets };
						clearChangedWorkspaceVectors();
						signalWorkspaceChange();
					}
					payload = null;
					planning = null;
					input.input.value = "";
					file.input.value = "";
					preview.replaceChildren(element("h3", "", "Import result"), reportList(report));
					preview.hidden = false;
					const imported = DevTrackImport.collections.reduce((total, kind) => total + (report.imported?.[kind] ?? 0), 0);
					status.textContent = "Import finished with " + imported + (imported === 1 ? " record." : " records.")
						+ (report.rejected?.length ? " Review the rejected entries below." : "");
					announce("Workspace import finished.");
					setDisabled(false);
					confirm.disabled = true;
				} catch (error) {
					setDisabled(false);
					confirm.disabled = false;
					status.textContent = "Import failed. " + error.message;
				}
			}, true);
			confirm.disabled = !ready;
			preview.append(confirm);
			preview.hidden = false;
			status.textContent = "";
		} catch (error) {
			invalidate();
			status.textContent = error.message;
		}
	};
	const parse = toolButton("Review JSON file", review, true);
	file.input.addEventListener("change", async () => {
		invalidate();
		status.textContent = "";
		const selected = file.input.files[0];
		if (!selected) return;
		if (selected.size > DevTrackImport.limits.bytes) {
			status.textContent = "Workspace JSON must be smaller than 2 MB.";
			return;
		}
		const version = generation;
		try {
			const text = await selected.text();
			if (version === generation) input.input.value = text;
		} catch { status.textContent = "Could not read this file."; }
	});
	input.input.addEventListener("input", () => { invalidate(); status.textContent = ""; });
	preview.hidden = true;
	panel.append(element("p", "tool-muted", "Import a JSON export from the workspace or account page. Profile details in the file are ignored; records are added to this workspace."),
		file.label, input.label, parse, status, preview);
	return panel;
}

function renderWorkspaceTool() {
	const root = $("workspace-tool");
	const tools = { sheets: workspaceSheets, report: workspaceReport, assistant: workspaceAssistant, import: workspaceImport };
	if (!data) {
		root.replaceChildren(element("p", "panel-placeholder", "Workspace records are unavailable until loading finishes."));
		return;
	}
	const result = tools[view]();
	root.replaceChildren(...(Array.isArray(result) ? result : [result]));
}

function blinkBriefing(minutes) {
	const panel = toolPanel("Daily briefing");
	const today = calendarKey(offsetDate());
	const horizon = calendarKey(offsetDate(7));
	const candidates = [];
	for (const item of data.practice) {
		if (item.reviewOn && item.reviewOn <= horizon) candidates.push({
				date: item.reviewOn, text: "Review " + item.problem, kind: "practice", item, minutes: 20,
			priority: item.reviewOn <= today ? 0 : 2
		});
	}
	for (const item of data.applications.filter(entry => !closed.includes(entry.status))) {
		if (item.followUpOn && item.followUpOn <= horizon) candidates.push({
			date: item.followUpOn, text: "Follow up with " + item.company, kind: "applications", item, minutes: 10,
			priority: item.followUpOn <= today ? 0 : 2
		});
		for (const round of item.rounds ?? []) {
			if (!round.date || round.date < today || round.date > horizon) continue;
			for (const task of round.tasks.filter(entry => !entry.done)) candidates.push({
				date: round.date, text: task.text, kind: "applications", item, minutes: 15, priority: 1
			});
		}
	}
	candidates.sort((a, b) => a.priority - b.priority || a.date.localeCompare(b.date));
	let used = 0;
	const list = element("ol", "assistant-steps");
	for (const task of candidates) {
		if (used + task.minutes > minutes) continue;
		used += task.minutes;
		const row = element("li");
		row.append(element("h3", "", task.text),
			element("p", "tool-muted", formatActionDate(task.date) + " · estimated " + task.minutes + " minutes"),
			sourceLink(task.kind, task.item));
		list.append(row);
	}
	panel.append(element("p", "tool-muted", "Estimated " + used + " of " + minutes + " minutes. Estimates are planning allowances."),
		list.children.length ? list : element("p", "tool-muted", "No scheduled tasks fit this time budget. Add a review, follow-up or interview task."));
	return panel;
}

function blinkPlanner(days, minutes, topic, options = {}) {
	const panel = toolPanel("Study plan preview");
	const match = topic.trim().toLowerCase();
	const today = calendarKey(offsetDate());
	const sheet = options.sheetId && (data.sheets ?? []).find(item => String(item._id) === options.sheetId);
	const allowed = sheet && new Set(sheet.problemIds);
	const linked = new Set(options.target?.round.problemIds ?? []);
	const weak = new Set(weakProblems().map(entry => entryId(entry.item)));
	const entries = data.practice.filter(item => (!allowed || allowed.has(entryId(item)))
		&& (!options.difficulty || item.difficulty === options.difficulty)
		&& (!match || [item.problem, item.platform, ...(item.tags ?? []), item.notes].join(" ").toLowerCase().includes(match)));
	const ranked = [...entries].sort((a, b) => {
		const due = item => item.reviewOn && item.reviewOn <= today ? 0 : 1;
		return due(a) - due(b) || Number(linked.has(entryId(b))) - Number(linked.has(entryId(a)))
			|| Number(weak.has(entryId(b))) - Number(weak.has(entryId(a)))
			|| (a.reviewOn || "9999").localeCompare(b.reviewOn || "9999");
	});
	const perDay = Math.floor(minutes / 20);
	const selected = ranked.slice(0, days * perDay);
	const list = element("ol", "assistant-steps");
	selected.forEach((item, index) => {
		const row = element("li");
		row.append(element("h3", "", "Day " + (Math.floor(index / perDay) + 1) + " · " + item.problem),
			element("p", "tool-muted", "Estimated 20 minutes" + (item.reviewOn ? " · Review " + shortDate(item.reviewOn) : "")),
			sourceLink("practice", item));
		list.append(row);
	});
	panel.append(element("p", "tool-muted", "Each task is estimated at 20 minutes. This preview does not change your records."),
		list.children.length ? list : element("p", "tool-muted", "No saved problems match this topic or time budget."));
	if (!selected.length) return panel;
	const form = element("form", "tool-form");
	const title = control("New sheet name", "input", { value: "Study plan", maxLength: 120, required: true });
	const status = statusText();
	const save = element("button", "button primary", "Create sheet from plan");
	save.type = "submit";
	form.append(title.label, save, status);
	form.addEventListener("submit", async event => {
		event.preventDefault();
		save.disabled = true;
		try {
			const ids = selected.map(entryId);
			if (ids.some(id => !data.practice.some(item => entryId(item) === id))) throw new Error("A problem was removed. Build the plan again.");
			const body = { title: title.input.value.trim(), problemIds: ids };
			if (!body.title) throw new Error("Enter a sheet name.");
			const sheet = demo ? { ...body, _id: crypto.randomUUID() }
				: await devtrackRequest("/sheets", { method: "POST", authenticated: true, body });
			saveSheets([sheet, ...(data.sheets ?? [])]);
			status.textContent = "Sheet created. Open Study sheets to see progress.";
			save.disabled = true;
		} catch (error) {
			status.textContent = error.message;
			save.disabled = false;
		}
	});
	panel.append(form);
	return panel;
}

function blinkMistakes() {
	const panel = toolPanel("Mistakes in your notes");
	const patterns = [
		["Boundary and off-by-one", /\b(off.by.one|boundary|boundaries|indexing error)\b/i],
		["Missing base case", /\b(base case|termination condition)\b/i],
		["Initialization", /\b(initialization|initialisation|initialize|initialise)\b/i],
		["Overflow", /\b(overflow|integer limit)\b/i],
		["Complexity", /\b(complexity|time limit|space usage)\b/i],
		["Loop conditions", /\b(loop condition|infinite loop)\b/i]
	];
	let found = 0;
	for (const [label, pattern] of patterns) {
		const records = data.practice.filter(item => item.notes && pattern.test(item.notes));
		if (!records.length) continue;
		found += records.length;
		panel.append(element("h3", "", label), reportRows(records, "practice",
			item => item.notes.slice(0, 160) + (item.notes.length > 160 ? "…" : ""), ""));
	}
	if (!found) panel.append(element("p", "tool-muted", "No matching observations were found in your saved notes."));
	else panel.append(element("p", "tool-muted", "These are keyword matches in notes. Review the source before treating them as mistakes."));
	return panel;
}

function blinkRevisionQueue() {
	const panel = toolPanel("Revision queue");
	const today = calendarKey(offsetDate());
	const previous = new Map(weakProblems().map(entry => [entryId(entry.item), entry.count]));
	const items = data.practice.filter(item => item.reviewOn || item.reviews?.length).map(item => {
		const days = item.reviewOn ? Math.floor((Date.parse(today + "T00:00:00Z") - Date.parse(item.reviewOn + "T00:00:00Z")) / 86400000) : 0;
		const last = item.reviews?.at(-1);
		const difficult = previous.get(entryId(item)) ?? 0;
		return { item, days, last, difficult, priority: Math.max(0, days) + difficult * 3 + (last?.rating === "Forgot" ? 3 : 0) };
	}).sort((a, b) => b.priority - a.priority || (a.item.reviewOn || "9999").localeCompare(b.item.reviewOn || "9999"));
	panel.append(element("p", "tool-muted", "Priority is a simple guide based on overdue days and recent difficult recall, not a prediction of forgetting."));
	if (!items.length) {
		panel.append(element("p", "tool-muted", "Schedule a review or record a recall rating to build your queue."));
		return panel;
	}
	const list = element("ul", "event-list");
	for (const { item, days, last, difficult } of items) {
		const row = element("li");
		const details = [
			days > 0 ? days + (days === 1 ? " day overdue" : " days overdue") : item.reviewOn ? "Review " + shortDate(item.reviewOn) : "",
			last ? "Last recall: " + last.rating + " · " + shortDate(last.day) : "",
			difficult ? difficult + " difficult recalls in the last 7 days" : ""
		].filter(Boolean).join(" · ");
		row.append(sourceLink("practice", item), element("span", "tool-muted", details));
		list.append(row);
	}
	panel.append(list);
	return panel;
}

function blinkApplicationActivity() {
	const panel = toolPanel("Application activity");
	const today = calendarKey(offsetDate());
	const stagesList = element("ul", "event-list");
	for (const stage of stages) {
		const count = data.applications.filter(item => item.status === stage).length;
		const row = element("li");
		row.append(element("span", "", stage), element("strong", "", count));
		stagesList.append(row);
	}
	panel.append(element("p", "tool-muted", "Counts reflect current application stages."), stagesList);
	const due = data.applications.filter(item => !closed.includes(item.status) && item.followUpOn && item.followUpOn <= today)
		.sort((a, b) => a.followUpOn.localeCompare(b.followUpOn));
	panel.append(element("h3", "", "Follow-ups due"),
		reportRows(due, "applications", item => formatActionDate(item.followUpOn), "No follow-ups due."));
	const interviews = upcomingRounds(calendarKey(offsetDate(7)));
	const list = element("ul", "event-list");
	for (const { item, round } of interviews) {
		const row = element("li");
		row.append(sourceLink("applications", item, item.company + " · " + round.title),
			element("span", "tool-muted", shortDate(round.date)));
		list.append(row);
	}
	panel.append(element("h3", "", "Interviews in the next 7 days"),
		list.children.length ? list : element("p", "tool-muted", "No interviews scheduled."));
	return panel;
}

function blinkFollowUp(application) {
	const panel = toolPanel("Follow-up draft");
	if (!application) {
		panel.append(element("p", "tool-muted", "Select a scheduled interview round to use its application details."));
		return panel;
	}
	const field = control("Edit the draft before copying", "textarea", {
		value: "Hello,\n\nI’m following up on my application for the " + application.role + " role at " + application.company
			+ ". I’d appreciate any updates you can share about the next steps.\n\nThank you,",
		rows: 7, maxLength: 4000
	});
	const status = statusText();
	const copy = toolButton("Copy draft", async () => {
		try {
			await navigator.clipboard.writeText(field.input.value);
			status.textContent = "Draft copied.";
		} catch {
			field.input.focus();
			field.input.select();
			status.textContent = "Select and copy the draft using your keyboard.";
		}
	});
	panel.append(element("p", "tool-muted", "Review the wording and add the recipient before sending."),
		sourceLink("applications", application), field.label, copy, status);
	return panel;
}

function blinkFlashcards() {
	const panel = toolPanel("Note flashcards");
	const problems = data.practice.filter(item => item.notes?.trim());
	if (!problems.length) {
		panel.append(element("p", "tool-muted", "Add a note to a practice problem to start a flashcard session."));
		return panel;
	}
	let index = 0;
	const card = element("div", "flashcard");
	const controls = element("div", "date-action-buttons");
	const show = () => {
		const item = problems[index];
		const answer = element("p", "flashcard-answer", item.notes);
		answer.hidden = true;
		const reveal = toolButton("Reveal saved note", () => {
			answer.hidden = false;
			reveal.hidden = true;
		});
		card.replaceChildren(element("p", "tool-muted", "Card " + (index + 1) + " of " + problems.length),
			element("h3", "", "What did you write about " + item.problem + "?"), reveal, answer,
			sourceLink("practice", item, "Open " + item.problem));
	};
	const previous = toolButton("Previous", () => {
		index = (index + problems.length - 1) % problems.length;
		show();
	});
	const next = toolButton("Next", () => {
		index = (index + 1) % problems.length;
		show();
	});
	controls.append(previous, next);
	panel.append(element("p", "tool-muted", "Recall your note before revealing it. Your review schedule will not change."),
		card, controls);
	show();
	return panel;
}

function blinkMockInterview() {
	const panel = toolPanel("Practice interview");
	const problems = data.practice.filter(item => item.notes?.trim());
	if (!problems.length) {
		panel.append(element("p", "tool-muted", "Add notes to a practice problem to start an interview question."));
		return panel;
	}
	const choice = control("Practice problem", "select");
	choice.input.append(...problems.map(item => new Option(item.problem, entryId(item))));
	const question = element("p", "");
	const response = control("Your explanation", "textarea", { rows: 5, maxLength: 4000 });
	const feedback = element("div", "mock-feedback");
	const updateQuestion = () => {
		const item = problems.find(problem => entryId(problem) === choice.input.value);
		question.textContent = "Explain your approach to " + item.problem + ", including its trade-offs.";
		response.input.value = "";
		feedback.replaceChildren();
	};
	const check = toolButton("Compare with saved note", () => {
		if (!response.input.value.trim()) {
			feedback.replaceChildren(element("p", "form-error", "Write your explanation first."));
			response.input.focus();
			return;
		}
		const item = problems.find(problem => entryId(problem) === choice.input.value);
		const note = element("p", "flashcard-answer", item.notes);
		feedback.replaceChildren(element("h3", "", "Your saved note"), note,
			element("p", "tool-muted", "Compare your explanation with the note. Blink has not graded your answer."),
			sourceLink("practice", item));
	});
	const hint = toolButton("Show a hint", () => {
		feedback.replaceChildren(element("p", "tool-muted", "Describe the data structure, the steps, and the time and space costs."));
	});
	choice.input.addEventListener("change", updateQuestion);
	panel.append(element("p", "tool-muted", "Practise one question at a time using your saved notes."),
		choice.label, question, response.label, hint, check, feedback);
	updateQuestion();
	return panel;
}

function blinkJobDescription(application) {
	const panel = toolPanel("Job description evidence");
	if (!application?.description?.trim()) {
		panel.append(element("p", "tool-muted", "Select a scheduled interview with a saved job description to compare."));
		return panel;
	}
	const topics = [
		"JavaScript", "TypeScript", "Python", "Java", "React", "Node.js", "SQL", "PostgreSQL",
		"MongoDB", "Redis", "Docker", "Kubernetes", "AWS", "Linux", "system design", "graphs",
		"dynamic programming", "data structures", "algorithms", "testing"
	];
	const includes = (text, topic) => {
		const escaped = topic.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
		return new RegExp("(^|[^\\p{L}\\p{N}])" + escaped + "(?=$|[^\\p{L}\\p{N}])", "iu").test(text);
	};
	const found = topics.filter(topic => includes(application.description, topic));
	panel.append(element("p", "tool-muted", "Evidence means a saved record mentions the same term. Missing evidence does not imply a missing skill."),
		sourceLink("applications", application));
	if (!found.length) {
		panel.append(element("p", "tool-muted", "No supported terms were found in this job description."));
		return panel;
	}
	for (const topic of found) {
		const related = data.practice.filter(item => includes([item.problem, item.platform, item.notes, ...(item.tags ?? [])].join(" "), topic));
		const group = element("section", "job-evidence");
		group.append(element("h3", "", topic),
			element("p", "tool-muted", related.length ? "Evidence found in practice records" : "No evidence in saved practice records"));
		if (related.length) group.append(reportRows(related, "practice", item => item.platform, ""));
		panel.append(group);
	}
	return panel;
}

function blinkChecklistProposal(selected) {
	const panel = toolPanel("Interview checklist preview");
	if (!selected) {
		panel.append(element("p", "tool-muted", "Add a dated interview round and link practice problems first."));
		return panel;
	}
	const { item, round } = selected;
	const existing = new Set((round.tasks ?? []).map(task => task.text.trim().toLowerCase()));
	const linked = (round.problemIds ?? []).map(id => data.practice.find(problem => entryId(problem) === String(id))).filter(Boolean);
	const proposals = linked.map(problem => ({ problem, text: "Review " + problem.problem }))
		.filter(proposal => !existing.has(proposal.text.toLowerCase()));
	panel.append(element("p", "tool-muted", "Select any proposed tasks, then save them to " + item.company + " · " + round.title + "."),
		sourceLink("applications", item));
	if (!proposals.length) {
		panel.append(element("p", "tool-muted", "No new tasks are available from linked problems."));
		return panel;
	}
	const choices = proposals.map(proposal => {
		const checkbox = element("input");
		checkbox.type = "checkbox";
		const label = element("label", "semantic-toggle");
		label.append(checkbox, element("span", "", proposal.text));
		const line = element("div", "proposal-row");
		line.append(label, sourceLink("practice", proposal.problem, "Open problem"));
		panel.append(line);
		return { ...proposal, checkbox };
	});
	const status = statusText();
	const save = toolButton("Add selected tasks", async () => {
		const chosen = choices.filter(choice => choice.checkbox.checked);
		if (!chosen.length) { status.textContent = "Select at least one task."; return; }
		save.disabled = true;
		try {
			const [list, practice] = demo ? [data.applications, data.practice] : await Promise.all([
				devtrackLoadCollection("applications"),
				devtrackLoadCollection("practice")
			]);
			const current = list.find(entry => entryId(entry) === entryId(item));
			const target = current?.rounds?.find(entry => String(entry._id) === String(round._id));
			if (!target) throw new Error("This interview is no longer available.");
			if (!demo && current.__v !== item.__v) throw new Error("This application changed. Reload the workspace and review the tasks again.");
			if (chosen.some(choice => !practice.some(problem => entryId(problem) === entryId(choice.problem))
				|| !target.problemIds?.includes(entryId(choice.problem)))) {
				throw new Error("A linked problem is no longer available. Reload and review the tasks again.");
			}
			const names = new Set((target.tasks ?? []).map(task => task.text.trim().toLowerCase()));
			const additions = chosen.filter(choice => !names.has(choice.text.toLowerCase()));
			if (!additions.length) throw new Error("Those tasks have already been added.");
			if ((target.tasks?.length ?? 0) + additions.length > 30) throw new Error("An interview can contain up to 30 checklist tasks.");
			const rounds = current.rounds.map(entry => ({
				_id: entry._id, title: entry.title, date: entry.date ?? "", notes: entry.notes ?? "",
				problemIds: entry.problemIds ?? [],
				tasks: String(entry._id) === String(round._id)
					? [...(entry.tasks ?? []), ...additions.map(choice => ({ text: choice.text, done: false }))]
					: entry.tasks ?? []
			}));
			const payload = { rounds, ...(!demo && { roundVersion: current.__v }) };
			const updated = await writeEntry("applications", current, payload);
			updateDataset("applications", updated);
			status.textContent = additions.length + (additions.length === 1 ? " task added." : " tasks added.");
			announce("Interview checklist updated.");
		} catch (error) {
			status.textContent = error.message;
			save.disabled = false;
		}
	}, true);
	panel.append(save, status);
	return panel;
}
