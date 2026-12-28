function offsetDate(offset = 0) {
	const date = new Date();
	date.setHours(12, 0, 0, 0);
	date.setDate(date.getDate() + offset);
	return date;
}

function calendarKey(date) {
	return Number.isFinite(+date) ? new Intl.DateTimeFormat("sv-SE", {
		year: "numeric", month: "2-digit", day: "2-digit"
	}).format(date) : "";
}

function seedDemo() {
	const problems = [
		["Merge Intervals", "LeetCode", "Medium", "Solved", 0, "Intervals", 1],
		["Number of Islands", "LeetCode", "Medium", "Solved", -1, "Graphs", -1],
		["Valid Parentheses", "LeetCode", "Easy", "Solved", -1, "Stacks", 3],
		["Course Schedule", "LeetCode", "Medium", "Attempted", -1, "Graphs", null],
		["Binary Search", "LeetCode", "Easy", "Solved", -3, "Binary search", 0],
		["Array Division", "CSES", "Medium", "Solved", -3, "Binary search", null],
		["Two Sum", "LeetCode", "Easy", "Solved", -3, "Arrays", null],
		["Distinct Numbers", "CSES", "Easy", "Solved", -5, "Sets", null],
		["Longest Substring", "LeetCode", "Medium", "Solved", -6, "Sliding window", null],
		["Traffic Lights", "CSES", "Hard", "Solved", -6, "Ordered sets", null]
	];
	const applications = [
		["Northstar Labs", "Backend Engineer", "Interview", 0],
		["Sable Systems", "Platform Engineer", "OA", 2],
		["Fern Software", "Software Engineer", "Applied", 4],
		["Juniper Computing", "Full Stack Engineer", "Applied", null],
		["Fallow Studio", "Software Engineer Intern", "Saved", null],
		["Alder Works", "Graduate Engineer", "Offer", null],
		["Monograph Tools", "Backend Engineer", "Rejected", null]
	];
	return {
		practice: problems.map(([problem, platform, difficulty, state, day, tag, review], index) => ({
			_id: "sample-problem-" + index, problem, platform, difficulty, state, tags: [tag],
			createdAt: offsetDate(day).toISOString(),
			...(index === 1 ? {
				notes: "Mark a cell visited when adding it to the queue.",
				reviews: [{ day: calendarKey(offsetDate(-4)), rating: "Needed a hint", interval: 3, nextOn: calendarKey(offsetDate(-1)) }]
			} : {}),
			solvedAt: state === "Solved" ? offsetDate(day).toISOString() : null,
			reviewOn: review === null ? "" : calendarKey(offsetDate(review))
		})),
		applications: applications.map(([company, role, status, followUp], index) => ({
			_id: "sample-application-" + index, company, role, status,
			createdAt: offsetDate(-index).toISOString(),
			followUpOn: followUp === null ? "" : calendarKey(offsetDate(followUp)),
			...(index === 0 ? {
				description: "Backend interview covering graphs, queues and trade-offs.",
				rounds: [{
					_id: "sample-round-0", title: "Technical interview", date: calendarKey(offsetDate(3)),
					notes: "Review graph traversal and explain time complexity.",
					problemIds: ["sample-problem-1", "sample-problem-3"],
					tasks: [{ text: "Review breadth-first search", done: false }, { text: "Read the job description", done: true }]
				}]
			} : {})
		})),
		sheets: [{ _id: "sample-sheet-0", title: "Graphs for interviews", problemIds: ["sample-problem-1", "sample-problem-3"] }]
	};
}
