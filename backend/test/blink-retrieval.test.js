const { test } = require("node:test");
const assert = require("node:assert/strict");
const blink = require("../../frontend/blink/retrieval");

test("BM25 retrieves matching notes and does not return unrelated records", () => {
	const docs = blink.documents({ practice: [
		{ _id: "a", problem: "Island traversal", tags: ["graphs"], notes: "Breadth first search uses a queue." },
		{ _id: "b", problem: "Binary search", notes: "Boundary conditions" }
	] });
	assert.equal(blink.search("queue graph", docs)[0].id, "a");
	assert.deepEqual(blink.search("docker", docs), []);
	assert.equal(blink.search("graph", docs)[0].id, "a");
});

test("repeated chunks from one record do not crowd out another source", () => {
	const docs = [
		...Array.from({ length: 20 }, () => ({ type: "practice", id: "a", content: "queue traversal" })),
		{ type: "practice", id: "b", content: "queue traversal" }
	];
	assert.deepEqual(blink.search("queue", docs, 2).map(hit => hit.id), ["a", "b"]);
	assert.deepEqual(blink.uniqueRecords(docs, 2).map(hit => hit.id), ["a", "b"]);
	assert.deepEqual(blink.uniqueRecords([{ type: "practice", id: "a" }, { type: "applications", id: "a" }], 2).map(hit => hit.type), ["practice", "applications"]);
});

test("embedding selection shares the budget between categories and records", () => {
	const docs = [
		{ type: "practice", id: "a", content: "first" },
		{ type: "practice", id: "a", content: "second" },
		{ type: "practice", id: "b", content: "other" },
		{ type: "applications", id: "c", content: "job" },
		{ type: "sheets", id: "d", content: "sheet" }
	];
	assert.deepEqual(blink.selectForEmbedding(docs, 4).map(doc => doc.content), ["first", "job", "sheet", "other"]);
	assert.deepEqual(blink.selectForEmbedding(docs, 8).map(doc => doc.content), ["first", "job", "sheet", "other", "second"]);
	assert.deepEqual(blink.selectForEmbedding(docs, 0), []);
});

test("documents come from the active workspace and reflect edits and deletions", () => {
	const one = { practice: [{ _id: "same", problem: "Owned", notes: "uniqueownerterm" }] };
	const two = { practice: [{ _id: "same", problem: "Another", notes: "differentterm" }] };
	assert.equal(blink.search("uniqueownerterm", blink.documents(one))[0].title, "Owned");
	assert.deepEqual(blink.search("uniqueownerterm", blink.documents(two)), []);
	one.practice[0].notes = "changed";
	assert.deepEqual(blink.search("uniqueownerterm", blink.documents(one)), []);
	one.practice = [];
	assert.deepEqual(blink.documents(one), []);
});

test("Porter stemming, stop words and the concept glossary improve standard search", () => {
	assert.equal(blink.stem("caching"), blink.stem("cached"));
	assert.equal(blink.stem("running"), "run");
	const docs = blink.documents({ practice: [
		{ _id: "heap", problem: "Min heap", notes: "A priority queue keeps the smallest value on top." },
		{ _id: "bfs", problem: "Breadth first search", notes: "Explore level by level with a queue." },
		{ _id: "graph", problem: "Graph traversal", notes: "Visit edges with DFS." }
	] });
	// "priority queue" adds a shared concept token. The record that only contains
	// "queue" still matches lexically but is not marked as a qualified match.
	const concept = blink.search("priority queue", docs);
	assert.equal(concept[0].id, "heap");
	assert.equal(concept[0].qualified, true);
	assert.equal(concept[0].matched.includes("priority queue"), true);
	assert.equal(concept.find(hit => hit.id === "bfs")?.qualified, false);
	// Stop words alone produce no terms and therefore no matches.
	assert.deepEqual(blink.search("what should I study for", docs), []);
	// A qualified match needs one term (single-term query), two distinct terms or a concept.
	assert.equal(blink.search("queue", docs)[0].qualified, true);
	const partial = blink.search("graph docker", docs);
	assert.deepEqual(partial.map(hit => hit.id), ["graph"]);
	assert.deepEqual(partial[0].matched, ["graph"]);
	assert.equal(partial[0].qualified, true);
	const stems = blink.documents({ practice: [{ _id: "cache", problem: "Memo table", notes: "Caching repeated results" }] });
	assert.equal(blink.search("cached", stems)[0].id, "cache");
});

test("interview and sheet documents link to their actual owner records", () => {
	const docs = blink.documents({
		practice: [{ _id: "p", problem: "Graph paths" }],
		applications: [{ _id: "a", company: "Acme", role: "Engineer", rounds: [{ _id: "r", title: "Screen", notes: "queue exploration" }] }],
		sheets: [{ _id: "s", title: "Graphs", problemIds: ["p"] }]
	});
	const interview = blink.search("queue", docs)[0];
	assert.equal(interview.id, "a");
	assert.equal(interview.parentId, "r");
	assert.equal(blink.search("paths", docs).some(item => item.type === "sheets" && item.id === "s"), true);
});
