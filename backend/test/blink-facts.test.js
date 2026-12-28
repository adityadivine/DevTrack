const { test } = require("node:test");
const assert = require("node:assert/strict");
const facts = require("../../frontend/blink/facts");

test("count uses local calendar month and real solved records", () => {
	const workspace = { practice: [
		{ _id: "a", state: "Solved", difficulty: "Medium", solvedAt: "2030-02-12T12:00:00Z" },
		{ _id: "b", state: "Attempted", difficulty: "Medium", solvedAt: "2030-02-12T12:00:00Z" },
		{ _id: "c", state: "Solved", difficulty: "Hard", solvedAt: "2030-02-12T12:00:00Z" },
		{ _id: "d", state: "Solved", difficulty: "Medium", solvedAt: "2030-01-12T12:00:00Z" }
	] };
	const result = facts.answer("How many medium problems did I solve this month?", workspace, "2030-02-20");
	assert.equal(result.sources.length, 1);
	assert.equal(result.sources[0].id, "a");
	assert.match(result.text, /^1 medium problem/);
	assert.equal(facts.answer("How many problems last year?", workspace, "2030-02-20"), null);
});

test("overdue and next interview exclude closed applications and future follow-ups", () => {
	const workspace = { applications: [
		{ _id: "a", company: "A", status: "Applied", followUpOn: "2030-02-19", rounds: [{ title: "Screen", date: "2030-02-22" }] },
		{ _id: "b", company: "B", status: "Rejected", followUpOn: "2030-02-18", rounds: [{ title: "Old", date: "2030-02-21" }] },
		{ _id: "c", company: "C", status: "Applied", followUpOn: "2030-02-21" }
	] };
	assert.deepEqual(facts.answer("Which applications are overdue for a follow-up?", workspace, "2030-02-20").sources,
		[{ type: "applications", id: "a" }]);
	assert.match(facts.answer("What is my next interview?", workspace, "2030-02-20").text, /Screen at A/);
});

test("generated quotes must be exact, cited and within supplied evidence", () => {
	const sources = [{ id: "a", content: "Queue traversal uses breadth first search." }];
	assert.equal(facts.validateExtractive('{"excerpts":[{"source":1,"quote":"Queue traversal uses breadth first search."}]}', sources).length, 1);
	assert.equal(facts.validateExtractive('{"excerpts":[{"source":2,"quote":"Queue traversal uses breadth first search."}]}', sources), null);
	assert.equal(facts.validateExtractive('{"excerpts":[{"source":1,"quote":"Queue traversal requires a GPU."}]}', sources), null);
	assert.equal(facts.validateExtractive("Uncited invented answer", sources), null);
});
