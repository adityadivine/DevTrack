const { randomUUID } = require("node:crypto");
const { test } = require("node:test");
const assert = require("node:assert/strict");

const origin = process.env.DEVTRACK_TEST_URL;
const password = "DevTrackTest42!";
const credentials = () => ({ email: randomUUID() + "@example.test", password });

async function request(path, { method = "GET", body, token, expected = 200 } = {}) {
	const headers = {};
	if (body !== undefined) headers["Content-Type"] = "application/json";
	if (token) headers.Authorization = "Bearer " + token;
	const response = await fetch(origin + path, {
		method, headers, body: body === undefined ? undefined : JSON.stringify(body)
	});
	const result = await response.json();
	assert.equal(response.status, expected, JSON.stringify(result));
	return result;
}

async function account() {
	const identity = credentials();
	await request("/register", { method: "POST", body: { ...identity, name: "Test Developer" }, expected: 201 });
	const { token } = await request("/login", { method: "POST", body: identity });
	return token;
}

test("incorrect passwords and unknown accounts receive the same login response", {
	skip: origin ? false : "Set DEVTRACK_TEST_URL for an isolated MongoDB server"
}, async () => {
	const identity = credentials();
	await request("/register", { method: "POST", body: { ...identity, name: "Test Developer" }, expected: 201 });
	const unknown = await request("/login", { method: "POST", expected: 401,
		body: { email: randomUUID() + "@example.test", password: "WrongPassword42!" } });
	const wrong = await request("/login", { method: "POST", expected: 401,
		body: { email: identity.email, password: "WrongPassword42!" } });
	assert.equal(unknown.error, wrong.error);
	assert.equal(typeof unknown.requestId, "string");
	assert.equal(typeof wrong.requestId, "string");
	assert.ok(unknown.requestId && wrong.requestId);
	assert.ok((await request("/login", { method: "POST", body: identity })).token);
});

test("Mongo-backed practice and application lifecycle and owner isolation", {
	skip: origin ? false : "Set DEVTRACK_TEST_URL for a server connected to a disposable MongoDB database"
}, async () => {
	assert.equal((await request("/api/ready")).status, "ready");
	const health = await fetch(origin + "/api/health");
	assert.equal(health.headers.get("x-content-type-options"), "nosniff");
	assert.equal(health.headers.get("x-frame-options"), "DENY");
	assert.equal(health.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
	assert.match(health.headers.get("x-request-id") ?? "", /^[a-f\d-]{36}$/);
	const missing = await fetch(origin + "/not-a-real-route?token=private", { headers: { "X-Request-Id": "trace-integration-1" } });
	assert.equal(missing.status, 404);
	assert.equal(missing.headers.get("x-request-id"), "trace-integration-1");
	assert.deepEqual(await missing.json(), { error: "Route not found", code: "NOT_FOUND", requestId: "trace-integration-1" });
	const malformed = await fetch(origin + "/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"name":"test"' });
	assert.equal(malformed.status, 400);
	const malformedBody = await malformed.json();
	assert.equal(malformedBody.code, "INVALID_JSON");
	assert.equal(malformedBody.requestId, malformed.headers.get("x-request-id"));
	const [owner, stranger] = await Promise.all([account(), account()]);
	await request("/dsa", { expected: 401 });
	await request("/api/account", { expected: 401 });
	const profile = await request("/api/account", { token: owner });
	const otherProfile = await request("/api/account", { token: stranger });
	assert.notEqual(profile.email, otherProfile.email);
	assert.equal(Object.hasOwn(profile, "password"), false);

	const problem = await request("/dsa", {
		method: "POST", token: owner, expected: 201,
		body: {
			problem: "Test graphs", platform: "Manual", difficulty: "Medium", state: "Attempted",
			reviewOn: "2030-02-28", notes: "Start with a queue.", tags: ["graphs"], url: "https://example.test/problem"
		}
	});
	assert.equal(problem.solvedAt, null);
	assert.equal(problem.reviewOn, "2030-02-28");
	assert.deepEqual(problem.tags, ["graphs"]);
	assert.deepEqual(await request("/dsa", { token: stranger }), []);
	await request("/dsa/" + problem._id, { method: "PUT", token: stranger, body: { state: "Solved" }, expected: 404 });
	await request("/dsa/" + problem._id, { method: "DELETE", token: stranger, expected: 404 });
	for (const body of [{ reviewOn: "2030-02-30" }, { url: "ftp://example.test" }, { tags: "graphs" }]) {
		await request("/dsa/" + problem._id, { method: "PUT", token: owner, body, expected: 400 });
	}
	const solved = await request("/dsa/" + problem._id, { method: "PUT", token: owner, body: { state: "Solved" } });
	assert.ok(Date.parse(solved.solvedAt));
	await request("/dsa/" + problem._id, { method: "PUT", token: owner, expected: 409,
		body: { notes: "Stale edit", recordVersion: problem.__v } });
	await request("/dsa/" + problem._id, { method: "DELETE", token: owner, expected: 409,
		body: { recordVersion: problem.__v } });
	await request("/dsa/" + problem._id, { method: "PUT", token: owner, expected: 400,
		body: { notes: "Invalid version", recordVersion: "0" } });
	const revised = await request("/dsa/" + problem.id, { method: "PUT", token: owner, body: { reviewOn: "" } });
	assert.equal(revised.solvedAt, solved.solvedAt);
	assert.equal(revised.notes, "Start with a queue.");
	assert.equal(revised.reviewOn, "");

	const legacy = await request("/dsa", {
		method: "POST", token: owner, expected: 201,
		body: { problem: "Legacy form", platform: "Manual", difficulty: "Easy" }
	});
	assert.equal(legacy.state, "Solved");

	const application = await request("/applications", {
		method: "POST", token: owner, expected: 201,
		body: {
			company: "Example Studio", role: "Engineer", status: "Saved", followUpOn: "2030-03-01",
			notes: "Send portfolio", url: "https://example.test/jobs/1"
		}
	});
	assert.deepEqual(await request("/applications", { token: stranger }), []);
	await request("/applications/" + application._id, {
		method: "PUT", token: stranger, expected: 404, body: { status: "Rejected" }
	});
	await request("/applications/" + application._id, { method: "DELETE", token: stranger, expected: 404 });
	const advanced = await request("/applications/" + application._id, {
		method: "PUT", token: owner, body: { status: "Interview" }
	});
	await request("/applications/" + application._id, { method: "PUT", token: owner, expected: 409,
		body: { notes: "Stale edit", recordVersion: application.__v } });
	await request("/applications/" + application._id, { method: "DELETE", token: owner, expected: 409,
		body: { recordVersion: application.__v } });
	assert.equal(advanced.status, "Interview");
	assert.equal(advanced.followUpOn, "2030-03-01");
	assert.equal(advanced.notes, "Send portfolio");

	await request("/applications/" + application._id, { method: "DELETE", token: owner });
	await request("/dsa/" + problem._id, { method: "DELETE", token: owner });
	await request("/dsa/" + legacy._id, { method: "DELETE", token: owner, body: { recordVersion: legacy.__v } });
	assert.deepEqual(await request("/applications", { token: owner }), []);
	assert.deepEqual(await request("/dsa", { token: owner }), []);
});

test("recall schedule uses calendar dates and caps independently recalled intervals", () => {
	const { nextReview } = require("../../frontend/prep-rules");
	assert.equal(nextReview("2030-02-28", "Forgot").nextOn, "2030-03-01");
	assert.equal(nextReview("2030-02-28", "Needed a hint").interval, 3);
	assert.equal(nextReview("2030-02-28", "Solved independently").interval, 7);
	assert.equal(nextReview("2030-02-28", "Solved independently", { rating: "Solved independently", interval: 45 }).interval, 60);
	assert.throws(() => nextReview("2030-02-30", "Forgot"), /valid review date/);
});

test("review summaries count recorded ratings within their inclusive date window", () => {
	const { reviewSummary } = require("../../frontend/prep-rules");
	const one = { _id: "a", reviews: [
		{ day: "2030-02-01", rating: "Forgot" }, { day: "2030-02-02", rating: "Needed a hint" },
		{ day: "2030-02-08", rating: "Solved independently" }, { day: "2030-02-09", rating: "Forgot" }
	] };
	const summary = reviewSummary([one, { _id: "b", reviews: [{ day: "2030-02-04", rating: "Unknown" }] }], "2030-02-02", "2030-02-08");
	assert.equal(summary.independent, 1);
	assert.equal(summary.hint, 1);
	assert.equal(summary.forgot, 0);
	assert.deepEqual(summary.records, [one]);
});

test("ambiguous legacy IDs cannot update or delete another record", {
	skip: origin ? false : "Set DEVTRACK_TEST_URL for an isolated MongoDB server"
}, async () => {
	const [owner, stranger] = await Promise.all([account(), account()]);
	const body = { id: 73101, problem: "Legacy problem", platform: "Manual", difficulty: "Easy" };
	const first = await request("/dsa", { method: "POST", token: owner, expected: 201, body });
	const second = await request("/dsa", { method: "POST", token: owner, expected: 201, body });
	const foreign = await request("/dsa", { method: "POST", token: stranger, expected: 201, body });
	await request("/dsa/73101", { method: "PUT", token: owner, expected: 409, body: { notes: "must not be saved" } });
	await request("/dsa/73101", { method: "DELETE", token: owner, expected: 409 });
	const strangerResult = await request("/dsa/73101", { method: "PUT", token: stranger, body: { notes: "owner-scoped" } });
	assert.equal(strangerResult._id, foreign._id);
	const records = await request("/dsa", { token: owner });
	assert.equal(records.length, 2);
	assert.ok(records.every(item => item.notes !== "must not be saved"));
	await request("/dsa/" + first._id, { method: "DELETE", token: owner });
	await request("/dsa/" + second._id, { method: "DELETE", token: owner });
	await request("/dsa/" + foreign._id, { method: "DELETE", token: stranger });
	const app = { id: 73102, company: "Legacy company", role: "Engineer", status: "Saved" };
	const firstApp = await request("/applications", { method: "POST", token: owner, expected: 201, body: app });
	const secondApp = await request("/applications", { method: "POST", token: owner, expected: 201, body: app });
	await request("/applications/73102", { method: "PUT", token: owner, expected: 409, body: { status: "Applied" } });
	await request("/applications/73102", { method: "DELETE", token: owner, expected: 409 });
	assert.equal((await request("/applications", { token: owner })).length, 2);
	await request("/applications/" + firstApp._id, { method: "DELETE", token: owner });
	await request("/applications/" + secondApp._id, { method: "DELETE", token: owner });
});

test("versioned pages use stable owner-scoped cursors", {
	skip: origin ? false : "Set DEVTRACK_TEST_URL for an isolated MongoDB server"
}, async () => {
	const [owner, stranger] = await Promise.all([account(), account()]);
	const collections = [
		{ create: "/dsa", page: "/api/v1/practice", body: { problem: "Page test", platform: "Manual", difficulty: "Easy" } },
		{ create: "/applications", page: "/api/v1/applications", body: { company: "Page company", role: "Engineer", status: "Saved" } },
		{ create: "/sheets", page: "/api/v1/sheets", body: { title: "Page sheet", problemIds: [] } }
	];
	for (const collection of collections) {
		const expected = [];
		for (let index = 0; index < 3; index++) expected.push((await request(collection.create,
			{ method: "POST", token: owner, expected: 201, body: collection.body }))._id);
		const foreign = await request(collection.create, { method: "POST", token: stranger, expected: 201, body: collection.body });
		let cursor, seen = [];
		do {
			const result = await request(collection.page + "?limit=2" + (cursor ? "&cursor=" + cursor : ""), { token: owner });
			assert.ok(result.items.length <= 2);
			seen.push(...result.items.map(item => item._id));
			cursor = result.nextCursor;
		} while (cursor);
		assert.deepEqual([...seen].sort(), [...expected].sort());
		assert.equal(new Set(seen).size, 3);
		assert.equal((await request(collection.page, { token: stranger })).items.length, 1);
		const foreignCursor = await request(collection.page + "?cursor=" + foreign._id, { token: owner });
		assert.ok(foreignCursor.items.every(item => expected.includes(item._id)));
		await request(collection.page, { expected: 401 });
		for (const query of ["?limit=0", "?limit=101", "?limit=1&limit=2", "?cursor=not-an-id"]) {
			await request(collection.page + query, { token: owner, expected: 400 });
		}
	}
});

test("interview links and sheets are owner scoped, and reviews and timeline persist", {
	skip: origin ? false : "Set DEVTRACK_TEST_URL for an isolated MongoDB server"
}, async () => {
	const [owner, stranger] = await Promise.all([account(), account()]);
	const problem = await request("/dsa", {
		method: "POST", token: owner, expected: 201, body: { problem: "Graph traversal", platform: "Manual", difficulty: "Easy" }
	});
	const foreign = await request("/dsa", {
		method: "POST", token: stranger, expected: 201, body: { problem: "Private graph", platform: "Manual", difficulty: "Easy" }
	});
	const review = await request("/dsa/" + problem._id, {
		method: "PUT", token: owner, body: { recallRating: "Needed a hint", reviewDay: "2030-02-28" }
	});
	assert.equal(review.reviewOn, "2030-03-03");
	assert.equal(review.reviews[0].rating, "Needed a hint");
	await request("/sheets", { method: "POST", token: stranger, expected: 400, body: { title: "Other user's sheet", problemIds: [problem._id] } });
	const sheet = await request("/sheets", { method: "POST", token: owner, expected: 201, body: { title: "Graphs", problemIds: [problem._id] } });
	assert.deepEqual(await request("/sheets", { token: stranger }), []);
	await request("/sheets/" + sheet._id, { method: "DELETE", token: stranger, expected: 404 });
	const editedSheet = await request("/sheets/" + sheet._id, { method: "PUT", token: owner,
		body: { title: "Graph practice", problemIds: [problem._id], recordVersion: sheet.__v } });
	assert.equal(editedSheet.__v, sheet.__v + 1);
	await request("/sheets/" + sheet._id, { method: "PUT", token: owner, expected: 409,
		body: { title: "Stale sheet", problemIds: [problem._id], recordVersion: sheet.__v } });
	await request("/sheets/" + sheet._id, { method: "DELETE", token: owner, expected: 409,
		body: { recordVersion: sheet.__v } });
	const legacyEdit = await request("/sheets/" + sheet._id, { method: "PUT", token: owner,
		body: { title: "Legacy client edit", problemIds: [problem._id] } });
	assert.equal(legacyEdit.__v, editedSheet.__v + 1);
	await request("/sheets/" + sheet._id, { method: "PUT", token: owner, expected: 409,
		body: { title: "Stale after legacy edit", problemIds: [problem._id], recordVersion: editedSheet.__v } });
	await request("/sheets/" + sheet._id, { method: "PUT", token: stranger, expected: 404,
		body: { title: "Foreign edit", problemIds: [], recordVersion: editedSheet.__v } });
	if (process.env.MONGODB_URI) {
		const mongoose = require("mongoose");
		const connection = await mongoose.createConnection(process.env.MONGODB_URI).asPromise();
		try {
			await connection.collection("sheets").updateOne({ _id: new mongoose.Types.ObjectId(sheet._id) }, { $unset: { __v: "" } });
			const migrated = await request("/sheets/" + sheet._id, { method: "PUT", token: owner,
				body: { title: "Legacy sheet", problemIds: [problem._id], recordVersion: 0 } });
			assert.equal(migrated.__v, 1);
		} finally { await connection.close(); }
	}
	const app = await request("/applications", {
		method: "POST", token: owner, expected: 201, body: { company: "Example", role: "Engineer", status: "Applied" }
	});
	const round = { title: "Technical screen", date: "2030-03-04", notes: "Review graphs", tasks: [{ text: "Revise BFS", done: false }] };
	await request("/applications/" + app._id, {
		method: "PUT", token: owner, expected: 400, body: { rounds: [{ ...round, problemIds: [foreign._id] }] }
	});
	const advanced = await request("/applications/" + app._id, {
		method: "PUT", token: owner, body: { status: "Interview", description: "Graph theory", rounds: [{ ...round, problemIds: [problem._id] }] }
	});
	assert.equal(advanced.rounds[0].tasks[0].done, false);
	assert.deepEqual(advanced.rounds[0].problemIds, [problem._id]);
	assert.ok(advanced.timeline.some(event => event.text.includes("Stage: Applied")));
	assert.ok(advanced.timeline.some(event => event.text.includes("Technical screen")));
	await request("/applications/" + app._id, {
		method: "PUT", token: owner, expected: 409, body: { roundVersion: app.__v, rounds: [] }
	});
	const current = await request("/applications", { token: owner });
	assert.equal(current[0].rounds[0].title, round.title);
	assert.deepEqual(await request("/applications", { token: stranger }), []);
	for (const [route, token] of [["/applications/" + app._id, owner], ["/sheets/" + sheet._id, owner],
		["/dsa/" + problem._id, owner], ["/dsa/" + foreign._id, stranger]]) {
		await request(route, { method: "DELETE", token });
	}
});
