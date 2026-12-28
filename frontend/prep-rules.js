"use strict";

const prepRules = (() => {
	const recallRatings = ["Forgot", "Needed a hint", "Solved independently"];

	function nextReview(day, rating, previous) {
		if (!recallRatings.includes(rating) || typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)) {
			throw new Error("Choose a valid recall rating and review date.");
		}
		const date = new Date(day + "T12:00:00Z");
		if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== day) throw new Error("Choose a valid review date.");
		const interval = rating === "Forgot" ? 1 : rating === "Needed a hint" ? 3
			: previous?.rating === rating ? Math.min(60, 2 * previous.interval) : 7;
		date.setUTCDate(date.getUTCDate() + interval);
		return { day, rating, interval, nextOn: date.toISOString().slice(0, 10) };
	}

	function timelineEvents(before, after, at = new Date().toISOString()) {
		const events = [];
		if (!before) return [{ at, text: "Application added at " + after.status }];
		if (before.status !== after.status) events.push("Stage: " + before.status + " → " + after.status);
		if ((before.followUpOn || "") !== (after.followUpOn || "")) {
			events.push(after.followUpOn ? "Follow-up scheduled for " + after.followUpOn : "Follow-up reminder cleared");
		}
		if ((before.notes || "") !== (after.notes || "")) events.push(after.notes ? "Application note: " + after.notes : "Application note cleared");
		if ((before.description || "") !== (after.description || "")) events.push("Job description updated");
		const previous = new Map((before.rounds ?? []).map(round => [String(round._id), round]));
		for (const round of after.rounds ?? []) {
			const old = previous.get(String(round._id));
			if (!old || old.title !== round.title || old.date !== round.date || old.notes !== round.notes) {
				const suffix = round.date ? " · " + round.date : "";
				events.push((old ? "Interview updated: " : "Interview added: ") + round.title + suffix);
				if (round.notes && old?.notes !== round.notes) events.push("Interview note: " + round.notes);
			}
			if (old) {
				const beforeTasks = (old.tasks ?? []).map(task => [task.text, Boolean(task.done)]);
				const afterTasks = (round.tasks ?? []).map(task => [task.text, Boolean(task.done)]);
				if (JSON.stringify(beforeTasks) !== JSON.stringify(afterTasks)) {
					events.push("Prep checklist updated: " + round.title + " · "
						+ afterTasks.filter(([, done]) => done).length + "/" + afterTasks.length + " done");
				}
			}
			previous.delete(String(round._id));
		}
		for (const round of previous.values()) events.push("Interview removed: " + round.title);
		return events.map(text => ({ at, text }));
	}

	function reviewSummary(practice, start, end) {
		const totals = { independent: 0, hint: 0, forgot: 0, records: [] };
		for (const item of practice ?? []) {
			let included = false;
			for (const review of item.reviews ?? []) {
				if (typeof review.day !== "string" || review.day < start || review.day > end) continue;
				const key = review.rating === "Solved independently" ? "independent"
					: review.rating === "Needed a hint" ? "hint" : review.rating === "Forgot" ? "forgot" : null;
				if (key) { totals[key]++; included = true; }
			}
			if (included) totals.records.push(item);
		}
		return totals;
	}

	return { recallRatings, nextReview, timelineEvents, reviewSummary };
})();

if (typeof module !== "undefined") module.exports = prepRules;
