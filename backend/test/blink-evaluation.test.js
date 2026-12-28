const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const blink = require("../../frontend/blink/retrieval");
const evaluation = require("../blink/evaluate");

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

test("evaluation fixtures are well formed and holdout is separate", () => {
	for (const set of Object.values(evaluation.SETS)) {
		const pairs = JSON.parse(fs.readFileSync(set.pairs, "utf8"));
		const negatives = JSON.parse(fs.readFileSync(set.negatives, "utf8"));
		assert.equal(pairs.length, 50);
		assert.equal(negatives.length, 50);
		assert.ok(pairs.every(pair => Array.isArray(pair) && pair.length === 2 && pair.every(value => typeof value === "string" && value.trim())));
		assert.ok(negatives.every(value => typeof value === "string" && value.trim()));
	}
	assert.notEqual(evaluation.SETS.paraphrase.pairs, evaluation.SETS.holdout.pairs);
});

test("offline model resolution accepts a direct path or a revision cache directory", () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "devtrack-model-path-"));
	try {
		assert.equal(evaluation.resolveLocalModelPath({ BLINK_MODEL_CACHE: root }), null);
		const revision = path.join(root, "Xenova", "all-MiniLM-L6-v2", "5356e92506bd45bf15c2295d5c8e19b5bc7abf94");
		fs.mkdirSync(revision, { recursive: true });
		fs.writeFileSync(path.join(revision, "config.json"), "{}");
		assert.equal(evaluation.resolveLocalModelPath({ BLINK_MODEL_CACHE: root }), revision);
		assert.equal(evaluation.resolveLocalModelPath({ BLINK_MODEL_PATH: revision }), revision);
	} finally { fs.rmSync(root, { recursive: true, force: true }); }
});
