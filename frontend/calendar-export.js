"use strict";

const DevTrackCalendar = (() => {
	const encoder = new TextEncoder();
	function escapeText(value) {
		return String(value ?? "").replace(/\\/g, "\\\\").replace(/\r\n|\r|\n/g, "\\n")
			.replace(/;/g, "\\;").replace(/,/g, "\\,");
	}
	function fold(line) {
		const lines = [];
		let current = "", bytes = 0;
		for (const character of line) {
			const length = encoder.encode(character).length;
			if (bytes + length > 75) { lines.push(current); current = " "; bytes = 1; }
			current += character;
			bytes += length;
		}
		lines.push(current);
		return lines.join("\r\n");
	}
	function dates(value) {
		if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
		const day = new Date(value + "T00:00:00Z");
		if (!Number.isFinite(+day) || day.toISOString().slice(0, 10) !== value) return null;
		const start = value.replaceAll("-", "");
		day.setUTCDate(day.getUTCDate() + 1);
		if (day.getUTCFullYear() > 9999) return null;
		return { start, end: day.toISOString().slice(0, 10).replaceAll("-", "") };
	}
	function build(workspace, { demo = false, now = new Date() } = {}) {
		const events = [];
		const add = (key, date, title) => {
			const range = dates(date);
			if (!range) return;
			events.push({ key, title, ...range });
		};
		for (const problem of workspace.practice ?? []) {
			const id = problem._id ?? problem.id;
			if (id != null) add("practice-" + id, problem.reviewOn, "Review: " + problem.problem);
		}
		for (const application of workspace.applications ?? []) {
			const id = application._id ?? application.id;
			if (id == null) continue;
			if (!["Rejected", "Withdrawn"].includes(application.status)) {
				add("followup-" + id, application.followUpOn, "Follow up: " + application.company + " · " + application.role);
			}
			for (const round of application.rounds ?? []) {
				if (round._id != null) add("round-" + id + "-" + round._id, round.date, "Interview: " + application.company + " · " + round.title);
			}
		}
		const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
		const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//DevTrack//Workspace calendar//EN", "CALSCALE:GREGORIAN"];
		for (const event of events) lines.push("BEGIN:VEVENT", "UID:" + escapeText((demo ? "demo-" : "") + event.key) + "@devtrack.local",
			"DTSTAMP:" + stamp, "DTSTART;VALUE=DATE:" + event.start, "DTEND;VALUE=DATE:" + event.end,
			"SUMMARY:" + escapeText(event.title), "END:VEVENT");
		lines.push("END:VCALENDAR");
		return { text: lines.map(fold).join("\r\n") + "\r\n", count: events.length };
	}
	return { build };
})();
if (typeof module !== "undefined") module.exports = DevTrackCalendar;
