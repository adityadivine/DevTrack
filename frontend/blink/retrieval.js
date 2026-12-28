"use strict";

const BlinkRetrieval = (() => {
	const stop = new Set(["what", "should", "study", "before", "interview", "with", "for", "the", "next", "help", "prepare",
		"and", "or", "from", "this", "that", "your", "how", "can", "about", "into", "role", "which", "have", "been"]);
	function tokens(text) {
		return (String(text ?? "").toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])
			.map(word => word.length > 4 && word.endsWith("s") ? word.slice(0, -1) : word)
			.filter(word => !stop.has(word));
	}

	function documents(workspace) {
		const result = [];
		const add = (type, id, title, field, value, parentId) => {
			const text = String(value ?? "").trim();
			if (!text) return;
			const paragraphs = text.split(/\n\s*\n/).filter(Boolean);
			let chunk = "";
			const emit = () => {
				if (chunk) result.push({ type, id: String(id), title, field, content: chunk, parentId });
				chunk = "";
			};
			for (const paragraph of paragraphs) {
				for (let offset = 0; offset < paragraph.length; offset += 1200) {
					const part = paragraph.slice(offset, offset + 1200);
					if (chunk && chunk.length + part.length > 1200) emit();
					chunk += (chunk ? "\n\n" : "") + part;
				}
			}
			emit();
		};
		for (const item of workspace.practice ?? []) {
			const id = item._id ?? item.id;
			add("practice", id, item.problem, "details", [item.problem, item.platform, item.difficulty, item.state ?? "Solved", ...(item.tags ?? [])].join(" "));
			add("practice", id, item.problem, "notes", item.notes);
			for (const review of item.reviews ?? []) add("practice", id, item.problem, "review", [review.day, review.rating, review.nextOn].join(" "));
		}
		for (const item of workspace.applications ?? []) {
			const id = item._id ?? item.id;
			const title = item.company + " · " + item.role;
			add("applications", id, title, "details", [item.company, item.role, item.status, item.followUpOn].join(" "));
			add("applications", id, title, "description", item.description);
			add("applications", id, title, "notes", item.notes);
			for (const event of item.timeline ?? []) add("applications", id, title, "timeline", event.text);
			for (const round of item.rounds ?? []) {
				add("applications", id, title, "interview", [round.title, round.date, round.notes, ...(round.tasks ?? []).map(task => task.text)].join(" "), String(round._id ?? ""));
			}
		}
		for (const sheet of workspace.sheets ?? []) {
			const problems = (sheet.problemIds ?? []).map(id => (workspace.practice ?? []).find(item => String(item._id ?? item.id) === String(id))?.problem).filter(Boolean);
			add("sheets", sheet._id, sheet.title, "details", [sheet.title, ...problems].join(" "));
		}
		return result;
	}

	function uniqueRecords(ranked, limit = 12) {
		const seen = new Set();
		return ranked.filter(item => {
			const key = item.type + ":" + item.id;
			if (seen.has(key)) return false;
			seen.add(key);
			return true;
		}).slice(0, limit);
	}

	function selectForEmbedding(docs, limit = 150) {
		const categories = new Map();
		for (const doc of docs) {
			if (!categories.has(doc.type)) categories.set(doc.type, new Map());
			const records = categories.get(doc.type);
			const id = String(doc.id);
			if (!records.has(id)) records.set(id, []);
			records.get(id).push(doc);
		}
		const queues = [...categories.values()].map(records => [...records.values()]);
		const selected = [];
		while (selected.length < limit && queues.some(queue => queue.length)) {
			for (const queue of queues) {
				if (!queue.length || selected.length >= limit) continue;
				const chunks = queue.shift();
				selected.push(chunks.shift());
				if (chunks.length) queue.push(chunks);
			}
		}
		return selected;
	}

	function search(query, docs, limit = 12) {
		const terms = [...new Set(tokens(query))];
		if (!terms.length || !docs.length) return [];
		const indexed = docs.map(doc => {
			const words = tokens(doc.content);
			const counts = new Map();
			for (const word of words) counts.set(word, (counts.get(word) ?? 0) + 1);
			return { doc, counts, length: words.length };
		});
		const average = indexed.reduce((sum, item) => sum + item.length, 0) / indexed.length || 1;
		const frequency = new Map(terms.map(term => [term, indexed.filter(item => item.counts.has(term)).length]));
		const ranked = indexed.map(item => {
			let score = 0;
			const matched = [];
			for (const term of terms) {
				const count = item.counts.get(term) ?? 0;
				if (!count) continue;
				matched.push(term);
				const idf = Math.log(1 + (indexed.length - frequency.get(term) + .5) / (frequency.get(term) + .5));
				score += idf * count * 2.2 / (count + 1.2 * (.25 + .75 * item.length / average));
			}
			return { ...item.doc, score, matched };
		}).filter(item => item.score > 0).sort((a, b) => b.score - a.score);
		return uniqueRecords(ranked, limit);
	}
	return { tokens, documents, search, uniqueRecords, selectForEmbedding };
})();
if (typeof module !== "undefined") module.exports = BlinkRetrieval;
if (typeof self !== "undefined") self.BlinkRetrieval = BlinkRetrieval;
