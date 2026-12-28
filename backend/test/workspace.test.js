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

test("Mongo-backed practice and application lifecycle and owner isolation", {
	skip: origin ? false : "Set DEVTRACK_TEST_URL for a server connected to a disposable MongoDB database"
}, async () => {
	assert.equal((await request("/api/ready")).status, "ready");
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
	assert.equal(advanced.status, "Interview");
	assert.equal(advanced.followUpOn, "2030-03-01");
	assert.equal(advanced.notes, "Send portfolio");

	await request("/applications/" + application._id, { method: "DELETE", token: owner });
	await request("/dsa/" + problem._id, { method: "DELETE", token: owner });
	await request("/dsa/" + legacy._id, { method: "DELETE", token: owner });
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
