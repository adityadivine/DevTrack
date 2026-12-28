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
