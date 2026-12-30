"use strict";

const BlinkRetrieval = (() => {
	// Small English stop-word list kept in sync with the bounded rewrite helper.
	const stop = new Set([
		"what", "should", "study", "before", "interview", "with", "for", "the", "next", "help", "prepare",
		"and", "or", "from", "this", "that", "your", "how", "can", "about", "into", "role", "which", "have",
		"been", "find", "used", "uses", "using", "use", "does", "when", "where", "why", "who", "will", "would",
		"could", "more", "most", "some", "any", "are", "was", "were", "has", "had", "its", "their", "they",
		"them", "than", "then", "also", "only", "each", "very", "just", "not", "but", "all", "one", "two",
		"three", "after", "during", "while", "through", "between", "without", "within", "above", "below", "over",
		"under", "again", "further", "once", "here", "there", "whom", "whose", "cause", "causes", "best", "way", "ways"
	]);

	// Classic Porter stemmer. It is deterministic and runs locally, so standard
	// search stays fast and works without a model download.
	function stem(input) {
		let word = String(input ?? "").toLowerCase();
		if (word.length < 3) return word;
		const consonant = index => {
			const char = word[index];
			if ("aeiou".includes(char)) return false;
			if (char === "y") return index === 0 ? true : !consonant(index - 1);
			return true;
		};
		const measure = () => {
			let count = 0, index = 0;
			while (index < word.length) {
				while (index < word.length && consonant(index)) index++;
				if (index >= word.length) break;
				while (index < word.length && !consonant(index)) index++;
				if (index >= word.length) break;
				count++;
			}
			return count;
		};
		const vowelInStem = () => {
			for (let index = 0; index < word.length; index++) if (!consonant(index)) return true;
			return false;
		};
		const doubleConsonant = () => word.length >= 2 && word[word.length - 1] === word[word.length - 2] && consonant(word.length - 1);
		const cvc = index => index >= 2 && consonant(index) && !consonant(index - 1) && consonant(index - 2) && !"wxy".includes(word[index]);
		if (word.endsWith("sses")) word = word.slice(0, -2);
		else if (word.endsWith("ies")) word = word.slice(0, -2);
		else if (word.endsWith("ss")) { /* keep the double s */ }
		else if (word.endsWith("s")) word = word.slice(0, -1);
		let step1bExtra = false;
		if (word.endsWith("eed")) {
			if (measure() > 0) word = word.slice(0, -1);
		} else if (word.endsWith("ed") && vowelInStem()) {
			word = word.slice(0, -2);
			step1bExtra = true;
		} else if (word.endsWith("ing") && vowelInStem()) {
			word = word.slice(0, -3);
			step1bExtra = true;
		}
		if (step1bExtra) {
			if (word.endsWith("at")) word += "e";
			else if (word.endsWith("bl")) word += "e";
			else if (word.endsWith("iz")) word += "e";
			else if (doubleConsonant() && !"lsz".includes(word[word.length - 1])) word = word.slice(0, -1);
			else if (measure() === 1 && cvc(word.length - 1)) word += "e";
		}
		if (word.endsWith("y") && vowelInStem()) word = word.slice(0, -1) + "i";
		const step2 = {
			ational: "ate", tional: "tion", enci: "ence", anci: "ance", izer: "ize", abli: "able", alli: "al",
			entli: "ent", eli: "e", ousli: "ous", ization: "ize", ation: "ate", ator: "ate", alism: "al",
			iveness: "ive", fulness: "ful", ousness: "ous", aliti: "al", iviti: "ive", biliti: "ble", logi: "log"
		};
		for (const [suffix, replacement] of Object.entries(step2)) {
			if (!word.endsWith(suffix)) continue;
			const base = word.slice(0, -suffix.length);
			const saved = word;
			word = base;
			if (measure() > 0) word = base + replacement;
			else word = saved;
			break;
		}
		const step3 = { icate: "ic", ative: "", alize: "al", iciti: "ic", ical: "ic", ful: "", ness: "" };
		for (const [suffix, replacement] of Object.entries(step3)) {
			if (!word.endsWith(suffix)) continue;
			const base = word.slice(0, -suffix.length);
			const saved = word;
			word = base;
			if (measure() > 0) word = base + replacement;
			else word = saved;
			break;
		}
		const step4 = ["al", "ance", "ence", "er", "ic", "able", "ible", "ant", "ement", "ment", "ent",
			"ou", "ism", "ate", "iti", "ous", "ive", "ize", "ion"];
		for (const suffix of step4) {
			if (!word.endsWith(suffix)) continue;
			const base = word.slice(0, -suffix.length);
			if (suffix === "ion" && !/[st]$/.test(base)) continue;
			const saved = word;
			word = base;
			if (measure() <= 1) word = saved;
			break;
		}
		if (word.endsWith("e")) {
			const base = word.slice(0, -1);
			const saved = word;
			word = base;
			if (!(measure() > 1 || (measure() === 1 && !cvc(word.length - 1)))) word = saved;
		}
		if (measure() > 1 && word.endsWith("ll")) word = word.slice(0, -1);
		return word;
	}

	// A compact domain glossary for standard search. Each entry is
	// [id, display label, ...aliases]. Matching aliases add a shared concept
	// token to both the query and saved records, never a model invocation.
	const conceptGroups = [
		["heap", "priority queue", "heap", "heaps", "priority queue", "priority queues", "min heap", "max heap", "binary heap"],
		["linkedlist", "linked list", "linked list", "linked lists", "chain of nodes", "node chain", "singly linked list", "doubly linked list"],
		["cycle", "cycle", "cycle", "cycles", "cyclic", "loop", "loops", "circular"],
		["slidingwindow", "sliding window", "sliding window", "sliding windows", "contiguous substring", "contiguous subarray", "contiguous segment", "contiguous range", "moving window", "moving range", "changing interval"],
		["twopointers", "two pointers", "two pointers", "two pointer", "opposite ends", "both sides", "both ends", "left and right pointers"],
		["mergesort", "merge sort", "merge sort", "mergesort", "stable sorting", "stable sort", "stable sorting algorithm", "recursive sorting"],
		["quicksort", "quick sort", "quick sort", "quicksort", "pivot partition"],
		["floyd", "tortoise and hare", "floyd", "tortoise and hare", "slow and fast pointers", "fast and slow pointers", "slow pointer", "fast pointer"],
		["backtracking", "backtracking", "backtracking", "backtrack", "generate permutations", "generate every arrangement", "undo choices", "undo choice"],
		["minimum", "minimum", "smallest", "minimum", "min", "least", "smaller"],
		["bracket", "parentheses", "parentheses", "parenthesis", "brackets", "balanced brackets", "nested parentheses"],
		["prefixsum", "prefix sum", "prefix sum", "prefix sums", "range sum", "subarray totals", "sum of subarray", "subarray sum", "subarray queries", "cumulative totals"],
		["dsu", "union find", "union find", "disjoint sets", "disjoint set", "connected components"],
		["dag", "topological sort", "topological sort", "topological ordering", "dependency order", "directed acyclic graph", "dag"],
		["shortestpath", "shortest path", "shortest path", "shortest paths", "minimum weighted route", "cheapest paths"],
		["hashmap", "hash map", "hash map", "hash maps", "hash table", "hash tables", "dictionary lookup", "count repeated values", "counts occurrences"],
		["bfs", "breadth first search", "breadth first search", "breadth-first search", "breadth first traversal", "level order"],
		["dfs", "depth first search", "depth first search", "depth-first search", "depth first traversal"],
		["binarysearch", "binary search", "binary search", "ordered list lookup", "sorted array search"],
		["recursion", "recursion", "recursion", "recursive", "recursively"],
		["memo", "memoization", "memoization", "memoisation", "memoize", "cache repeated function", "avoid recomputing"],
		["dynamicprogramming", "dynamic programming", "dynamic programming", "overlapping subproblems", "reuse solutions", "reuse solution", "smaller subproblems"],
		["inorder", "inorder traversal", "inorder", "in-order", "inorder traversal", "in order traversal", "left root right", "visit left root right"],
		["intervalscheduling", "interval scheduling", "interval scheduling", "nonoverlapping intervals", "non overlapping intervals", "maximum nonoverlapping intervals", "finishing times", "activity selection", "greedy scheduling"],
		["editdistance", "edit distance", "edit distance", "word transformation", "minimum word transformation", "insertions deletions substitutions", "levenshtein"],
		["offbyone", "off by one", "off by one", "off-by-one", "wrong index", "array boundaries", "array boundary"],
		["httpcaching", "http caching", "http caching", "conditional request", "etag validators", "etag validator", "etag"],
		["container", "container", "docker container", "container image", "isolated image", "containerize", "containerized", "isolated environment"],
		["wal", "write ahead log", "write ahead log", "write ahead logging", "recovery journal", "database recovery journal", "write ahead"],
		["interval", "interval", "interval", "intervals", "range", "time range", "time ranges"],
		["stringmatch", "string matching", "string matching", "pattern search", "pattern matching"],
		["kmp", "kmp", "kmp", "knuth morris pratt"],
		["trie", "trie", "trie", "prefix tree", "prefix lookup"],
		["matrixgrid", "grid or matrix", "grid", "grids", "matrix", "matrices", "adjacent cells", "flood fill"],
		["permutation", "permutation", "permutation", "permutations", "arrangement", "arrangements"],
		["graph", "graph", "graph", "graphs", "neighbors", "vertices", "edges"],
		["subsequence", "subsequence", "subsequence", "subsequences", "shared character sequence", "common subsequence"],
		["nextgreater", "next greater element", "next greater element", "next greater elements", "nearest larger value", "monotonic stack"],
		["consistenthashing", "consistent hashing", "consistent hashing", "partition keys", "key redistribution", "node redistribution", "redistribution when nodes change"]
	];
	const conceptLabels = new Map(conceptGroups.map(([id, label]) => [id, label]));
	const conceptTrie = new Map();
	let maxPhraseWords = 1;
	const rawWords = text => String(text ?? "").toLowerCase().replace(/[-_/]+/g, " ").match(/[\p{L}\p{N}]+/gu) ?? [];
	for (const [id, , ...aliases] of conceptGroups) {
		for (const alias of aliases) {
			const parts = rawWords(alias).map(stem);
			if (!parts.length) continue;
			maxPhraseWords = Math.max(maxPhraseWords, parts.length);
			let node = conceptTrie;
			for (const part of parts) {
				if (!node.has(part)) node.set(part, new Map());
				node = node.get(part);
			}
			node.set("$", id);
		}
	}

	function analyze(text) {
		const raw = rawWords(text);
		const allStems = raw.map(stem);
		const words = [];
		const display = new Map();
		for (let index = 0; index < raw.length; index++) {
			const value = allStems[index];
			if (value.length < 3 || stop.has(raw[index]) || stop.has(value)) continue;
			words.push(value);
			if (!display.has(value)) display.set(value, raw[index]);
		}
		const concepts = [];
		for (let index = 0; index < allStems.length; index++) {
			let node = conceptTrie;
			for (let offset = 0; offset < maxPhraseWords && index + offset < allStems.length; offset++) {
				node = node.get(allStems[index + offset]);
				if (!node) break;
				const id = node.get("$");
				if (id) concepts.push(id);
			}
		}
		return { words, concepts, display };
	}

	const conceptToken = id => "concept:" + id;
	function tokens(text) {
		const analyzed = analyze(text);
		return [...analyzed.words, ...analyzed.concepts.map(conceptToken)];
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
		const queryAnalysis = analyze(query);
		const termDisplay = new Map();
		for (const [value, original] of queryAnalysis.display) termDisplay.set(value, original);
		for (const id of queryAnalysis.concepts) {
			const token = conceptToken(id);
			if (!termDisplay.has(token)) termDisplay.set(token, conceptLabels.get(id) ?? id);
		}
		const terms = [...termDisplay.keys()];
		if (!terms.length || !docs.length) return [];
		const indexed = docs.map(doc => {
			const analysis = analyze(doc.content);
			const counts = new Map();
			const add = token => counts.set(token, (counts.get(token) ?? 0) + 1);
			for (const word of analysis.words) add(word);
			for (const id of analysis.concepts) add(conceptToken(id));
			let length = 0;
			for (const count of counts.values()) length += count;
			return { doc, counts, length };
		});
		const average = indexed.reduce((sum, item) => sum + item.length, 0) / indexed.length || 1;
		const frequency = new Map(terms.map(term => [term, indexed.filter(item => item.counts.has(term)).length]));
		const ranked = indexed.map(item => {
			let score = 0;
			const matchedTerms = [];
			for (const term of terms) {
				const count = item.counts.get(term) ?? 0;
				if (!count) continue;
				matchedTerms.push(term);
				const idf = Math.log(1 + (indexed.length - frequency.get(term) + .5) / (frequency.get(term) + .5));
				score += idf * count * 2.2 / (count + 1.2 * (.25 + .75 * item.length / average));
			}
			const matched = [...new Set(matchedTerms.map(term => termDisplay.get(term)))];
			const qualified = terms.length === 1 || matchedTerms.length >= 2 || matchedTerms.some(term => term.startsWith("concept:"));
			return { ...item.doc, score, matched, qualified };
		}).filter(item => item.score > 0).sort((a, b) => b.score - a.score || a.type.localeCompare(b.type) || a.id.localeCompare(b.id));
		return uniqueRecords(ranked, limit);
	}
	return { tokens, stem, documents, search, uniqueRecords, selectForEmbedding };
})();
if (typeof module !== "undefined") module.exports = BlinkRetrieval;
if (typeof self !== "undefined") self.BlinkRetrieval = BlinkRetrieval;
