"use strict";

const BlinkFacts = (() => {
	function answer(query, workspace, today) {
		const text = String(query).toLowerCase();
		const practice = workspace.practice ?? [];
		const applications = workspace.applications ?? [];
		const id = item => String(item._id ?? item.id);
		const isCount = /\b(how many|count|number of)\b/.test(text);
		const difficulty = ["easy", "medium", "hard"].find(level => new RegExp("\\b" + level + "\\b").test(text));
		if (isCount && /\b(problem|problems|solved)\b/.test(text)) {
			const month = /\b(this month|current month)\b/.test(text);
			const calendarWeek = /\bthis week\b/.test(text);
			const week = /\b(last 7 days|past 7 days)\b/.test(text);
			const day = /\b(today)\b/.test(text);
			const recognized = /\b(all time|total|this month|current month|this week|last 7 days|past 7 days|today)\b/.test(text);
			if (/\b(last week|last month|last year|this year|yesterday|past month|last 30 days)\b/.test(text)) return null;
			const current = new Date(today + "T12:00:00");
			const start = new Date(current);
			if (week) start.setDate(start.getDate() - 6);
			if (calendarWeek) start.setDate(start.getDate() - (start.getDay() + 6) % 7);
			if (month) start.setDate(1);
			const key = date => {
				if (!Number.isFinite(+date)) return "";
				return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
			};
			const earliest = day ? today : month || week || calendarWeek ? key(start) : "";
			const matching = practice.filter(item => {
				if ((item.state ?? "Solved") !== "Solved") return false;
				if (difficulty && item.difficulty?.toLowerCase() !== difficulty) return false;
				const date = item.solvedAt ?? item.createdAt;
				return !earliest || Boolean(date && key(new Date(date)) >= earliest && key(new Date(date)) <= today);
			});
			const label = difficulty ? difficulty + " " : "";
			const period = day ? "today" : month ? "this month" : calendarWeek ? "this week (Monday through today)"
				: week ? "in the last 7 days" : "in your workspace";
			return {
				text: matching.length + " " + label + (matching.length === 1 ? "problem is" : "problems are") + " marked solved " + period + ".",
				note: earliest ? "Older records without a solve date use their creation date." : "This count reflects current problem status.",
				sources: matching.map(item => ({ type: "practice", id: id(item) })), recognized
			};
		}
		if (/\b(overdue|late)\b/.test(text) && /\b(follow.?up|application|applications)\b/.test(text)) {
			const matches = applications.filter(item => item.followUpOn && item.followUpOn < today && !["Rejected", "Withdrawn"].includes(item.status));
			return { text: matches.length + (matches.length === 1 ? " application has" : " applications have") + " an overdue follow-up.",
				sources: matches.map(item => ({ type: "applications", id: id(item) })) };
		}
		if (/\b(next|upcoming)\b/.test(text) && /\b(interview|round)\b/.test(text)) {
			const rounds = applications.filter(item => !["Rejected", "Withdrawn"].includes(item.status)).flatMap(item =>
				(item.rounds ?? []).filter(round => round.date >= today).map(round => ({ item, round })))
				.sort((a, b) => a.round.date.localeCompare(b.round.date));
			const first = rounds[0];
			return first ? { text: "Your next recorded interview is " + first.round.title + " at " + first.item.company + " on " + first.round.date + ".",
				sources: [{ type: "applications", id: id(first.item) }] }
				: { text: "There are no upcoming interviews recorded in your workspace.", sources: [] };
		}
		return null;
	}

	function validateExtractive(output, sources) {
		if (typeof output !== "string" || !Array.isArray(sources)) return null;
		let parsed;
		try { parsed = JSON.parse(output); } catch { return null; }
		if (!parsed || !Array.isArray(parsed.excerpts) || !parsed.excerpts.length || parsed.excerpts.length > 4) return null;
		const seen = new Set();
		const selected = [];
		for (const entry of parsed.excerpts) {
			if (!entry || !Number.isInteger(entry.source) || typeof entry.quote !== "string") return null;
			const source = sources[entry.source - 1];
			const quote = entry.quote.trim();
			if (!source || quote.length < 12 || quote.length > 400 || !source.content.includes(quote)) return null;
			const key = entry.source + ":" + quote;
			if (!seen.has(key)) selected.push({ source, quote });
			seen.add(key);
		}
		return selected;
	}
	return { answer, validateExtractive };
})();
if (typeof module !== "undefined") module.exports = BlinkFacts;
if (typeof self !== "undefined") self.BlinkFacts = BlinkFacts;
