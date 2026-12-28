"use strict";

const DevTrackImport = (() => {
	const formats = ["devtrack-workspace", "devtrack-account-export"];
	const limits = {
		bytes: 2 * 1024 * 1024,
		total: 3500,
		practice: 2000,
		applications: 1000,
		sheets: 500
	};
	const collections = ["practice", "applications", "sheets"];
	const states = ["To do", "Attempted", "Solved"];
	const difficulties = ["Easy", "Medium", "Hard"];
	const stages = ["Saved", "Applied", "OA", "Interview", "Offer", "Rejected", "Withdrawn"];
	const ratings = ["Forgot", "Needed a hint", "Solved independently"];

	function isPlainObject(value) {
		return value !== null && typeof value === "object" && !Array.isArray(value);
	}

	function normalizeKey(value) {
		return String(value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
	}

	function duplicateKey(kind, item) {
		if (!isPlainObject(item)) return "";
		const fields = kind === "practice" ? [item.problem, item.platform]
			: kind === "applications" ? [item.company, item.role] : [item.title];
		if (fields.some(value => typeof value !== "string" || !normalizeKey(value))) return "";
		return fields.map(normalizeKey).join("\u0000");
	}

	function text(value, label, max, required = false) {
		if (value === undefined || value === null) {
			if (required) throw new Error(label + " is required.");
			return "";
		}
		if (typeof value !== "string") throw new Error(label + " must be text.");
		const trimmed = value.trim();
		if (required && !trimmed) throw new Error(label + " is required.");
		if (trimmed.length > max) throw new Error(label + " is too long.");
		return trimmed;
	}

	function link(value) {
		const url = text(value, "Link", 2048);
		if (url && (!URL.canParse(url) || !["http:", "https:"].includes(new URL(url).protocol))) {
			throw new Error("Use an HTTP or HTTPS link.");
		}
		return url;
	}

	function dateText(value, label, required = false) {
		if (value === undefined || value === null || value === "") {
			if (required) throw new Error(label + " is required.");
			return "";
		}
		if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
			throw new Error(label + " must be a valid YYYY-MM-DD date.");
		}
		const date = new Date(value + "T12:00:00Z");
		if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== value) {
			throw new Error(label + " must be a valid YYYY-MM-DD date.");
		}
		return value;
	}

	function isoText(value, label) {
		if (value === undefined || value === null || value === "") return null;
		if (typeof value !== "string") throw new Error(label + " must be an ISO date.");
		const date = new Date(value);
		if (!Number.isFinite(+date)) throw new Error(label + " must be an ISO date.");
		return date.toISOString();
	}

	function tags(value) {
		if (value === undefined || value === null) return [];
		if (!Array.isArray(value)) throw new Error("Tags must be a list.");
		if (value.length > 8) throw new Error("Use up to 8 tags.");
		const result = [];
		for (const tag of value) {
			if (typeof tag !== "string") throw new Error("Tags must be text.");
			const trimmed = tag.trim();
			if (!trimmed) continue;
			if (trimmed.length > 40) throw new Error("Each tag must be 40 characters or fewer.");
			if (!result.includes(trimmed)) result.push(trimmed);
		}
		if (result.length > 8) throw new Error("Use up to 8 tags.");
		return result;
	}

	function idList(value, label) {
		if (value === undefined || value === null) return [];
		if (!Array.isArray(value) || value.length > 200 || value.some(id => typeof id !== "string" || !id.trim() || id.length > 200)) {
			throw new Error(label + " must contain up to 200 valid IDs.");
		}
		return [...new Set(value.map(id => id.trim()))];
	}

	function reviews(value) {
		if (value === undefined || value === null) return [];
		if (!Array.isArray(value) || value.length > 500) throw new Error("Review history must contain up to 500 items.");
		return value.map(item => {
			if (!isPlainObject(item) || !ratings.includes(item.rating)
				|| !Number.isSafeInteger(item.interval) || item.interval < 1 || item.interval > 3650) {
				throw new Error("Review history contains an invalid item.");
			}
			return {
				day: dateText(item.day, "Review date", true),
				rating: item.rating,
				interval: item.interval,
				nextOn: dateText(item.nextOn, "Next review date", true)
			};
		});
	}

	function validatePractice(record) {
		if (!isPlainObject(record)) throw new Error("Practice record must be an object.");
		const difficulty = text(record.difficulty, "Difficulty", 20, true);
		if (!difficulties.includes(difficulty)) throw new Error("Choose a valid difficulty.");
		const state = text(record.state ?? "Solved", "Status", 20, true);
		if (!states.includes(state)) throw new Error("Choose a valid practice status.");
		const solvedAt = state === "Solved" ? isoText(record.solvedAt, "Solved date") : null;
		return {
			problem: text(record.problem, "Problem", 200, true),
			platform: text(record.platform, "Platform", 80, true),
			difficulty,
			state,
			tags: tags(record.tags),
			notes: text(record.notes, "Notes", 4000),
			url: link(record.url),
			reviewOn: dateText(record.reviewOn, "Review date"),
			reviews: reviews(record.reviews),
			solvedAt
		};
	}

	function rounds(value) {
		if (value === undefined || value === null) return [];
		if (!Array.isArray(value) || value.length > 30) throw new Error("Use up to 30 interview rounds.");
		return value.map(round => {
			if (!isPlainObject(round)) throw new Error("Each interview round must be an object.");
			const tasks = round.tasks ?? [];
			if (!Array.isArray(tasks) || tasks.length > 30) throw new Error("Use up to 30 checklist items per interview.");
			return {
				title: text(round.title, "Round title", 120, true),
				date: dateText(round.date, "Interview date"),
				notes: text(round.notes, "Round notes", 4000),
				problemIds: idList(round.problemIds, "Linked problems"),
				tasks: tasks.map(task => {
					if (!isPlainObject(task) || typeof task.done !== "boolean") throw new Error("Checklist items need text and a done state.");
					return { text: text(task.text, "Checklist item", 180, true), done: task.done };
				})
			};
		});
	}

	function timeline(value) {
		if (value === undefined || value === null) return [];
		if (!Array.isArray(value) || value.length > 500) throw new Error("Timeline must contain up to 500 events.");
		return value.map(event => {
			if (!isPlainObject(event)) throw new Error("Each timeline event must be an object.");
			const at = isoText(event.at, "Timeline date");
			if (!at) throw new Error("Timeline date is required.");
			return { at, text: text(event.text, "Timeline event", 4000, true) };
		});
	}

	function validateApplication(record) {
		if (!isPlainObject(record)) throw new Error("Application record must be an object.");
		const status = text(record.status, "Stage", 20, true);
		if (!stages.includes(status)) throw new Error("Choose a valid application stage.");
		return {
			company: text(record.company, "Company", 120, true),
			role: text(record.role, "Role", 120, true),
			status,
			notes: text(record.notes, "Notes", 4000),
			description: text(record.description, "Job description", 4000),
			url: link(record.url),
			followUpOn: dateText(record.followUpOn, "Follow-up date"),
			rounds: rounds(record.rounds),
			timeline: timeline(record.timeline)
		};
	}

	function validateSheet(record) {
		if (!isPlainObject(record)) throw new Error("Study sheet record must be an object.");
		return {
			title: text(record.title, "Sheet title", 120, true),
			problemIds: idList(record.problemIds, "Sheet problems")
		};
	}

	const validators = { practice: validatePractice, applications: validateApplication, sheets: validateSheet };

	function validateEnvelope(payload) {
		if (!isPlainObject(payload)) throw new Error("Workspace file must contain a JSON object.");
		if (!formats.includes(payload.format)) throw new Error("Choose a DevTrack workspace or account export file.");
		if (payload.version !== 1) throw new Error("Use a version 1 DevTrack workspace export.");
		if (!isPlainObject(payload.records)) throw new Error("Workspace file is missing its records.");
		const unknown = Object.keys(payload.records).filter(key => !collections.includes(key));
		if (unknown.length) throw new Error("Workspace file contains an unsupported record type.");
		const result = { format: payload.format, version: 1, exportedAt: isoText(payload.exportedAt, "Export date"), collections: {} };
		let total = 0;
		for (const kind of collections) {
			const list = payload.records[kind] ?? [];
			if (!Array.isArray(list)) throw new Error(kind + " records must be a list.");
			if (list.length > limits[kind]) throw new Error("Workspace file contains too many " + kind + " records.");
			total += list.length;
			result.collections[kind] = list;
		}
		if (total > limits.total) throw new Error("Workspace file contains too many records.");
		return result;
	}

	function parseWorkspaceText(source) {
		if (typeof source !== "string" || !source.trim()) throw new Error("Paste or choose a workspace JSON export first.");
		if (source.length > limits.bytes) throw new Error("Workspace JSON must be smaller than 2 MB.");
		let payload;
		try { payload = JSON.parse(source); } catch { throw new Error("This file is not valid JSON."); }
		validateEnvelope(payload);
		return payload;
	}

	function labelFor(kind, record) {
		if (!isPlainObject(record)) return "Record";
		const value = kind === "practice" ? record.problem : kind === "applications" ? record.company : record.title;
		return typeof value === "string" && value.trim() ? value.trim().slice(0, 80) : "Record";
	}

	function sourceIds(record) {
		if (!isPlainObject(record)) return [];
		const ids = [];
		for (const key of ["_id", "id"]) {
			const value = record[key];
			if ((typeof value === "string" && value.trim()) || Number.isFinite(value)) ids.push(String(value).trim());
		}
		return [...new Set(ids)];
	}

	function planWorkspaceImport(payload, existing = {}) {
		const envelope = validateEnvelope(payload);
		const plan = { format: envelope.format, version: envelope.version, exportedAt: envelope.exportedAt, collections: {} };
		for (const kind of collections) {
			const current = Array.isArray(existing[kind]) ? existing[kind] : [];
			const existingKeys = new Map();
			for (const item of current) {
				const key = duplicateKey(kind, item);
				if (key && !existingKeys.has(key)) existingKeys.set(key, String(item._id ?? item.id ?? ""));
			}
			const fileKeys = new Map();
			const ready = [];
			const duplicates = [];
			const rejected = [];
			envelope.collections[kind].forEach((raw, offset) => {
				const index = offset + 1;
				const label = labelFor(kind, raw);
				const ids = sourceIds(raw);
				try {
					const record = validators[kind](raw);
					const key = duplicateKey(kind, record);
					if (existingKeys.has(key)) {
						duplicates.push({ index, label, sourceIds: ids, match: "existing", targetId: existingKeys.get(key), reason: "Matches an existing record." });
					} else if (fileKeys.has(key)) {
						duplicates.push({ index, label, sourceIds: ids, match: "file", readyIndex: fileKeys.get(key), reason: "Duplicate within this file." });
					} else {
						fileKeys.set(key, ready.length);
						ready.push({ index, label, sourceIds: ids, record });
					}
				} catch (error) {
					rejected.push({ index, label, sourceIds: ids, reason: error.message });
				}
			});
			plan.collections[kind] = { ready, duplicates, rejected };
		}
		return plan;
	}

	function summarize(plan) {
		const summary = {};
		for (const kind of collections) {
			const collection = plan.collections[kind];
			summary[kind] = { ready: collection.ready.length, duplicates: collection.duplicates.length, rejected: collection.rejected.length };
		}
		return summary;
	}

	function remapIds(ids, idMap, validIds) {
		const mapped = [];
		const seen = new Set();
		let dropped = 0;
		for (const id of ids) {
			const target = idMap.get(id) ?? (validIds.has(id) ? id : "");
			if (!target) { dropped++; continue; }
			if (!seen.has(target)) { seen.add(target); mapped.push(target); }
		}
		return { mapped, dropped };
	}

	function applyPlan(plan, existing = {}, options = {}) {
		if (!plan || !plan.collections) throw new Error("Review a workspace file before importing.");
		const newId = options.newId ?? ((kind, index) => kind + "-" + index + "-" + Math.random().toString(36).slice(2, 10));
		const now = options.now instanceof Date ? options.now : new Date();
		const nowIso = now.toISOString();
		const initialTimeline = options.initialTimeline
			?? (record => [{ at: nowIso, text: "Application added at " + record.status }]);
		const sourceToPractice = new Map();
		const validPracticeIds = new Set();
		const base = {
			practice: Array.isArray(existing.practice) ? existing.practice : [],
			applications: Array.isArray(existing.applications) ? existing.applications : [],
			sheets: Array.isArray(existing.sheets) ? existing.sheets : []
		};
		for (const item of base.practice) validPracticeIds.add(String(item._id ?? item.id));

		const addedPractice = [];
		const practiceByReadyIndex = new Map();
		const practicePlan = plan.collections.practice;
		for (const duplicate of practicePlan.duplicates) {
			if (duplicate.match === "existing" && duplicate.targetId) {
				for (const id of duplicate.sourceIds) sourceToPractice.set(id, duplicate.targetId);
			}
		}
		practicePlan.ready.forEach((entry, readyIndex) => {
			const record = entry.record;
			const id = String(newId("practice", entry.index));
			const created = {
				...record, _id: id, createdAt: nowIso,
				solvedAt: record.state === "Solved" ? record.solvedAt ?? nowIso : null
			};
			addedPractice.push(created);
			practiceByReadyIndex.set(readyIndex, id);
			validPracticeIds.add(id);
			for (const sourceId of entry.sourceIds) sourceToPractice.set(sourceId, id);
		});
		for (const duplicate of practicePlan.duplicates) {
			if (duplicate.match !== "file") continue;
			const target = practiceByReadyIndex.get(duplicate.readyIndex);
			if (target) for (const id of duplicate.sourceIds) sourceToPractice.set(id, target);
		}

		let droppedLinks = 0;
		const addedApplications = [];
		for (const entry of plan.collections.applications.ready) {
			const record = entry.record;
			const preparedRounds = record.rounds.map((round, roundIndex) => {
				const result = remapIds(round.problemIds, sourceToPractice, validPracticeIds);
				droppedLinks += result.dropped;
				return { ...round, _id: String(newId("round", entry.index + ":" + roundIndex)), problemIds: result.mapped };
			});
			const events = record.timeline.length ? record.timeline : initialTimeline(record, nowIso);
			addedApplications.push({
				...record,
				_id: String(newId("applications", entry.index)),
				createdAt: nowIso,
				rounds: preparedRounds,
				timeline: events.slice(-500).map(event => ({ at: event.at, text: event.text }))
			});
		}

		const addedSheets = [];
		for (const entry of plan.collections.sheets.ready) {
			const result = remapIds(entry.record.problemIds, sourceToPractice, validPracticeIds);
			droppedLinks += result.dropped;
			addedSheets.push({
				_id: String(newId("sheets", entry.index)),
				title: entry.record.title,
				problemIds: result.mapped,
				createdAt: nowIso
			});
		}

		const rejected = [];
		for (const kind of collections) {
			for (const item of plan.collections[kind].rejected) rejected.push({ kind, ...item });
		}
		return {
			data: {
				practice: [...addedPractice, ...base.practice],
				applications: [...addedApplications, ...base.applications],
				sheets: [...addedSheets, ...base.sheets]
			},
			imported: { practice: addedPractice.length, applications: addedApplications.length, sheets: addedSheets.length },
			duplicates: {
				practice: practicePlan.duplicates.length,
				applications: plan.collections.applications.duplicates.length,
				sheets: plan.collections.sheets.duplicates.length
			},
			rejected,
			droppedLinks
		};
	}

	return {
		formats, limits, collections, states, difficulties, stages,
		duplicateKey, validatePractice, validateApplication, validateSheet,
		validateEnvelope, parseWorkspaceText, planWorkspaceImport, summarize, applyPlan
	};
})();

if (typeof module !== "undefined") module.exports = DevTrackImport;
