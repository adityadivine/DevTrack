const { test } = require("node:test");
const assert = require("node:assert/strict");
const calendar = require("../../frontend/calendar-export");

test("calendar exports all-day dates with stable identifiers and escaped text", () => {
	const workspace = {
		practice: [{ _id: "p1", problem: "Queue, graph; test\nInjected: no", reviewOn: "2030-02-28", notes: "Private notes" }],
		applications: [{ _id: "a1", company: "Example", role: "Engineer", status: "Applied", followUpOn: "2030-03-01",
			rounds: [{ _id: "r1", title: "Screen", date: "2030-03-04" }] },
		{ _id: "a2", company: "Closed", role: "Engineer", status: "Rejected", followUpOn: "2030-03-01" }]
	};
	const result = calendar.build(workspace, { now: new Date("2030-02-01T12:34:56Z") });
	assert.equal(result.count, 3);
	assert.match(result.text, /DTSTAMP:20300201T123456Z\r\n/);
	assert.match(result.text, /UID:practice-p1@devtrack\.local\r\n/);
	assert.match(result.text, /DTSTART;VALUE=DATE:20300228\r\nDTEND;VALUE=DATE:20300301/);
	assert.ok(result.text.includes("SUMMARY:Review: Queue\\, graph\\; test\\nInjected: no"));
	assert.equal(result.text.includes("Private notes"), false);
	assert.equal(result.text.includes("followup-a2"), false);
	assert.equal(result.text.includes("\r\nInjected:"), false);
});

test("calendar omits invalid dates and folds UTF-8 lines without splitting characters", () => {
	const result = calendar.build({ practice: [
		{ _id: "a", problem: "界".repeat(80), reviewOn: "2030-02-30" },
		{ _id: "b", problem: "界".repeat(80), reviewOn: "2030-01-02" },
		{ problem: "No stable ID", reviewOn: "2030-01-02" }
	] }, { demo: true, now: new Date("2030-01-01T00:00:00Z") });
	assert.equal(result.count, 1);
	assert.match(result.text, /UID:demo-practice-b@devtrack\.local/);
	for (const line of result.text.split("\r\n")) assert.ok(Buffer.byteLength(line) <= 75);
	assert.ok(result.text.replace(/\r\n /g, "").includes("界".repeat(80)));
});
