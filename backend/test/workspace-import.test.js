const { randomUUID } = require("node:crypto");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const DevTrackImport = require("../../frontend/workspace-import");

const origin = process.env.DEVTRACK_TEST_URL;
const password = "DevTrackTest42!";

function samplePayload() {
	return {
		format: "devtrack-account-export",
		version: 1,
		exportedAt: "2030-01-05T10:00:00.000Z",
		account: { email: "attacker@example.test", provider: "local" },
		records: {
			practice: [
				{
					_id: "old-p1", id: 9001, userId: "someone-else", problem: "Graph Search", platform: "LeetCode",
					difficulty: "Medium", state: "Solved", tags: [" graphs ", "graphs", "BFS"], notes: "Use a queue.",
					url: "https://example.test/graph", reviewOn: "2030-02-28",
					solvedAt: "2030-01-02T10:00:00.000Z",
					reviews: [{ day: "2030-01-01", rating: "Needed a hint", interval: 3, nextOn: "2030-01-04" }],
					unexpected: "ignored"
				},
				{
					_id: "old-p2", problem: " graph   search ", platform: "leetcode", difficulty: "Hard",
					state: "Attempted", tags: []
				},
				{ _id: "old-p3", problem: "Existing Problem", platform: "LeetCode", difficulty: "Easy", state: "Solved" },
				{ _id: "old-p4", problem: "Broken Date", platform: "LeetCode", difficulty: "Easy", state: "Solved", reviewOn: "2030-02-30" }
			],
			applications: [
				{
					_id: "old-a1", userId: "someone-else", company: "Acme", role: "Engineer", status: "Interview",
					notes: "Prepare examples", description: "Backend role", url: "https://example.test/job",
					followUpOn: "2030-03-01",
					rounds: [{
						_id: "old-r1", title: "Technical interview", date: "2030-03-03", notes: "Systems",
						problemIds: ["old-p1", "old-p2", "missing", "existing-problem"],
						tasks: [{ text: "Review queues", done: false }]
					}],
					timeline: [{ at: "2030-01-03T00:00:00.000Z", text: "Application added at Applied" }],
					unexpected: "ignored"
				},
				{ _id: "old-a2", company: "Acme Corporation", role: "Intern", status: "Hired" }
			],
			sheets: [
				{ _id: "old-s1", userId: "someone-else", title: "Graphs", problemIds: ["old-p1", "missing", "existing-problem"] },
				{ _id: "old-s2", title: "   " }
			]
		}
	};
}

test("workspace import validation and planning deduplicate within a file and against existing records", () => {
	const payload = samplePayload();
	const existing = {
		practice: [{ _id: "existing-problem", problem: "existing problem", platform: "LEETCODE" }],
		applications: [],
		sheets: []
	};
	const plan = DevTrackImport.planWorkspaceImport(payload, existing);
	const summary = DevTrackImport.summarize(plan);
	assert.deepEqual(summary, {
		practice: { ready: 1, duplicates: 2, rejected: 1 },
		applications: { ready: 1, duplicates: 0, rejected: 1 },
		sheets: { ready: 1, duplicates: 0, rejected: 1 }
	});
	const fileDuplicate = plan.collections.practice.duplicates.find(item => item.match === "file");
	const existingDuplicate = plan.collections.practice.duplicates.find(item => item.match === "existing");
	assert.equal(fileDuplicate.readyIndex, 0);
	assert.equal(existingDuplicate.targetId, "existing-problem");
	assert.match(plan.collections.practice.rejected[0].reason, /valid YYYY-MM-DD/);

	const result = DevTrackImport.applyPlan(plan, existing, {
		newId: (kind, index) => kind + "-" + index,
		now: new Date("2030-01-06T12:00:00.000Z")
	});
	assert.deepEqual(result.imported, { practice: 1, applications: 1, sheets: 1 });
	assert.deepEqual(result.duplicates, { practice: 2, applications: 0, sheets: 0 });
	assert.equal(result.rejected.length, 3);
	assert.equal(result.droppedLinks, 2);
	assert.equal(result.data.practice.length, 2);
	assert.equal(result.data.practice[0]._id, "practice-1");
	assert.deepEqual(result.data.practice[0].tags, ["graphs", "BFS"]);
	assert.equal(result.data.practice[0].solvedAt, "2030-01-02T10:00:00.000Z");
	assert.equal(result.data.practice[0].reviews[0].rating, "Needed a hint");
	assert.equal(Object.hasOwn(result.data.practice[0], "userId"), false);
	assert.equal(Object.hasOwn(result.data.practice[0], "unexpected"), false);

	const application = result.data.applications[0];
	assert.equal(application._id, "applications-1");
	assert.deepEqual(application.rounds[0].problemIds, ["practice-1", "existing-problem"]);
	assert.equal(application.rounds[0]._id, "round-1:0");
	assert.equal(application.timeline[0].at, "2030-01-03T00:00:00.000Z");
	assert.equal(application.createdAt, "2030-01-06T12:00:00.000Z");
	assert.equal(result.data.sheets[0]._id, "sheets-1");
	assert.deepEqual(result.data.sheets[0].problemIds, ["practice-1", "existing-problem"]);
});

test("workspace import validates envelopes, links, dates and nested records", () => {
	const parse = text => DevTrackImport.parseWorkspaceText(text);
	assert.throws(() => parse(""), /Paste or choose/);
	assert.throws(() => parse("{nope"), /not valid JSON/);
	assert.throws(() => parse("x".repeat(DevTrackImport.limits.bytes + 1)), /smaller than 2 MB/);
	const base = () => ({ format: "devtrack-workspace", version: 1, records: { practice: [], applications: [], sheets: [] } });
	assert.doesNotThrow(() => DevTrackImport.validateEnvelope(base()));
	const parsed = parse(JSON.stringify(base()));
	assert.equal(parsed.format, "devtrack-workspace");
	assert.deepEqual(parsed.records, { practice: [], applications: [], sheets: [] });
	assert.doesNotThrow(() => DevTrackImport.planWorkspaceImport(parsed, {}));
	for (const mutate of [
		payload => { payload.format = "other"; },
		payload => { payload.version = 2; },
		payload => { payload.records = []; },
		payload => { payload.records.notes = []; },
		payload => { payload.records.practice = "no"; }
	]) {
		const payload = base();
		mutate(payload);
		assert.throws(() => DevTrackImport.validateEnvelope(payload));
	}
	assert.throws(() => DevTrackImport.validatePractice({ problem: "P", platform: "Manual", difficulty: "Easy", url: "ftp://example.test" }), /HTTP or HTTPS/);
	assert.throws(() => DevTrackImport.validatePractice({ problem: "P", platform: "Manual", difficulty: "Impossible" }), /valid difficulty/);
	assert.throws(() => DevTrackImport.validatePractice({ problem: "P", platform: "Manual", difficulty: "Easy", tags: new Array(9).fill("x") }), /up to 8 tags/);
	assert.throws(() => DevTrackImport.validatePractice({ problem: "P", platform: "Manual", difficulty: "Easy",
		reviews: [{ day: "2030-01-01", rating: "Unknown", interval: 1, nextOn: "2030-01-02" }] }), /invalid item/);
	assert.throws(() => DevTrackImport.validateApplication({ company: "C", role: "R", status: "Saved",
		timeline: [{ at: "not-a-date", text: "Event" }] }), /ISO date/);
	assert.throws(() => DevTrackImport.validateApplication({ company: "C", role: "R", status: "Saved",
		rounds: [{ title: "Round", tasks: [{ text: "Task", done: "no" }] }] }), /done state/);
	assert.throws(() => DevTrackImport.validateSheet({ title: "Sheet", problemIds: [123] }), /valid IDs/);

	const noTimeline = {
		format: "devtrack-workspace", version: 1,
		records: {
			practice: [],
			applications: [{ _id: "a1", company: "Acme", role: "Engineer", status: "Applied" }],
			sheets: []
		}
	};
	const result = DevTrackImport.applyPlan(DevTrackImport.planWorkspaceImport(noTimeline, {}), {}, {
		newId: () => "new-id", now: new Date("2030-02-01T00:00:00.000Z")
	});
	assert.deepEqual(result.data.applications[0].timeline, [{ at: "2030-02-01T00:00:00.000Z", text: "Application added at Applied" }]);
});

async function request(route, { method = "GET", body, token, expected = 200, rawBody } = {}) {
	const headers = {};
	if (body !== undefined || rawBody !== undefined) headers["Content-Type"] = "application/json";
	if (token) headers.Authorization = "Bearer " + token;
	const response = await fetch(origin + route, {
		method, headers, body: rawBody !== undefined ? rawBody : body === undefined ? undefined : JSON.stringify(body)
	});
	const result = await response.json();
	assert.equal(response.status, expected, JSON.stringify(result));
	return result;
}

async function account() {
	const identity = { email: randomUUID() + "@example.test", password };
	await request("/register", { method: "POST", body: { ...identity, name: "Import Tester" }, expected: 201 });
	return (await request("/login", { method: "POST", body: identity })).token;
}

test("workspace JSON import is owner-scoped, deduplicates, remaps links and reports rejected rows", {
	skip: origin ? false : "Set DEVTRACK_TEST_URL for an isolated MongoDB server",
	timeout: 60000
}, async () => {
	const [owner, stranger] = await Promise.all([account(), account()]);
	const existingProblem = await request("/dsa", { method: "POST", token: owner, expected: 201,
		body: { problem: "Existing Problem", platform: "LeetCode", difficulty: "Easy", state: "Solved", notes: "Keep this note" } });
	const existingApplication = await request("/applications", { method: "POST", token: owner, expected: 201,
		body: { company: "Existing Co", role: "Engineer", status: "Saved", notes: "Original" } });
	const existingSheet = await request("/sheets", { method: "POST", token: owner, expected: 201,
		body: { title: "Existing sheet", problemIds: [existingProblem._id] } });
	const payload = samplePayload();
	const keepId = existingProblem._id;
	payload.records.practice.find(item => item._id === "old-p3").problem = "Existing Problem";
	payload.records.applications[0].rounds[0].problemIds =
		payload.records.applications[0].rounds[0].problemIds.map(id => id === "existing-problem" ? keepId : id);
	payload.records.sheets[0].problemIds =
		payload.records.sheets[0].problemIds.map(id => id === "existing-problem" ? keepId : id);
	payload.records.applications.push({
		_id: "old-existing-app", company: " existing   co ", role: "ENGINEER", status: "Offer", notes: "Must not overwrite"
	});
	payload.records.sheets.push({ _id: "old-existing-sheet", title: " existing sheet ", problemIds: [] });

	await request("/api/v1/account/import", { method: "POST", body: payload, expected: 401 });
	// Authentication runs before the larger body parser, so anonymous oversized requests are rejected early.
	await request("/api/v1/account/import", { method: "POST", expected: 401,
		rawBody: "{\"format\":\"devtrack-workspace\",\"version\":1,\"records\":{\"practice\":[{\"notes\":\"" + "x".repeat(2 * 1024 * 1024) + "\"}]}}" });
	const invalid = await request("/api/v1/account/import", { method: "POST", token: owner, expected: 400,
		body: { format: "devtrack-workspace", version: 99, records: {} } });
	assert.equal(invalid.code, "INVALID_IMPORT");
	assert.equal(typeof invalid.requestId, "string");

	const report = await request("/api/v1/account/import", { method: "POST", token: owner, body: payload });
	assert.deepEqual(report.imported, { practice: 1, applications: 1, sheets: 1 });
	assert.deepEqual(report.duplicates, { practice: 2, applications: 1, sheets: 1 });
	assert.equal(report.rejected.length, 3);
	assert.equal(report.droppedLinks, 2);
	assert.equal(report.rejected.filter(item => item.kind === "practice").length, 1);

	const [practice, applications, sheets] = await Promise.all([
		request("/dsa", { token: owner }), request("/applications", { token: owner }), request("/sheets", { token: owner })
	]);
	assert.equal(practice.length, 2);
	assert.equal(applications.length, 2);
	assert.equal(sheets.length, 2);
	const original = practice.find(item => item._id === existingProblem._id);
	assert.equal(original.notes, "Keep this note");
	const importedProblem = practice.find(item => item.problem === "Graph Search");
	assert.ok(importedProblem);
	assert.equal(importedProblem.solvedAt, "2030-01-02T10:00:00.000Z");
	assert.equal(importedProblem.reviews[0].rating, "Needed a hint");
	assert.equal(importedProblem.reviews[0].interval, 3);
	assert.equal(Object.hasOwn(importedProblem, "unexpected"), false);
	assert.equal(importedProblem.userId, original.userId);

	const importedApplication = applications.find(item => item.company === "Acme");
	assert.ok(importedApplication);
	assert.equal(importedApplication.userId, original.userId);
	assert.deepEqual(importedApplication.rounds[0].problemIds, [importedProblem._id, existingProblem._id]);
	assert.equal(importedApplication.timeline[0].text, "Application added at Applied");
	assert.equal(importedApplication.timeline[0].at, "2030-01-03T00:00:00.000Z");
	const originalApplication = applications.find(item => item._id === existingApplication._id);
	assert.equal(originalApplication.notes, "Original");
	assert.equal(originalApplication.status, "Saved");
	const importedSheet = sheets.find(item => item.title === "Graphs");
	assert.ok(importedSheet);
	assert.deepEqual(importedSheet.problemIds, [importedProblem._id, existingProblem._id]);
	const originalSheet = sheets.find(item => item._id === existingSheet._id);
	assert.equal(originalSheet.title, "Existing sheet");

	assert.deepEqual(await request("/dsa", { token: stranger }), []);
	assert.deepEqual(await request("/applications", { token: stranger }), []);
	assert.deepEqual(await request("/sheets", { token: stranger }), []);

	const repeat = await request("/api/v1/account/import", { method: "POST", token: owner, body: payload });
	assert.deepEqual(repeat.imported, { practice: 0, applications: 0, sheets: 0 });
	assert.equal(repeat.rejected.length, 3);
	assert.equal((await request("/dsa", { token: owner })).length, 2);
	assert.equal((await request("/applications", { token: owner })).length, 2);
	assert.equal((await request("/sheets", { token: owner })).length, 2);

	// A valid restore above the normal 100kb API limit still works, while huge bodies fail cleanly.
	const bulk = await account();
	const payloads = Array.from({ length: 30 }, (_, index) => ({
		_id: "bulk-" + index, problem: "Bulk problem " + index, platform: "Manual", difficulty: "Easy",
		state: "Solved", notes: "n".repeat(3900)
	}));
	const bulkBody = { format: "devtrack-workspace", version: 1, records: { practice: payloads, applications: [], sheets: [] } };
	assert.ok(JSON.stringify(bulkBody).length > 100000);
	assert.equal((await request("/api/v1/account/import", { method: "POST", token: bulk, body: bulkBody })).imported.practice, 30);
	const tooLarge = await request("/api/v1/account/import", { method: "POST", token: bulk, expected: 413,
		rawBody: "{\"format\":\"devtrack-workspace\",\"version\":1,\"records\":{\"practice\":[{\"notes\":\"" + "x".repeat(2 * 1024 * 1024) + "\"}]}}" });
	assert.equal(tooLarge.code, "PAYLOAD_TOO_LARGE");
	assert.equal(typeof tooLarge.requestId, "string");
});
