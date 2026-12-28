const { test } = require("node:test");
const assert = require("node:assert/strict");
const blink = require("../../frontend/blink/retrieval");

test("BM25 finds the expected record across 50 labeled synthetic topic queries", () => {
	const topics = ["graph", "binary", "dynamic", "window", "queue", "stack", "tree", "sorting", "hashing", "recursion",
		"heap", "linked", "greedy", "trie", "matrix", "prefix", "suffix", "string", "array", "search",
		"backtracking", "iteration", "pointer", "bitmask", "number", "prime", "interval", "path", "cycle", "union",
		"partition", "sequence", "subarray", "substring", "topology", "shortest", "longest", "palindrome", "matching", "scheduling",
		"permutation", "combination", "optimization", "memoization", "traversal", "branch", "divide", "merging", "counting", "encoding"];
	const workspace = { practice: topics.map((topic, i) => ({
		_id: String(i), problem: "Problem " + i, notes: "Technique marker " + topic, tags: [topic]
	})) };
	const docs = blink.documents(workspace);
	let found = 0;
	for (const [i, topic] of topics.entries()) {
		if (blink.search(topic, docs, 5).some(hit => hit.id === String(i))) found++;
	}
	assert.equal(found, 50);
});
