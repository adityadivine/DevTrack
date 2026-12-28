const preview = document.querySelector(".product-preview");
const sample = seedDemo();
const day = calendarKey(offsetDate());
const tasks = [
	...sample.practice.filter(item => item.reviewOn === day).map(item => ({
		title: item.problem, action: "Review problem", view: "practice"
	})),
	...sample.applications.filter(item => item.followUpOn === day).map(item => ({
		title: item.company, action: "Application follow-up", view: "applications"
	}))
];
const list = document.getElementById("preview-tasks");
for (const task of tasks) {
	const link = document.createElement("a");
	link.href = "dashboard.html?demo=1#" + task.view;
	const text = document.createElement("span");
	const title = document.createElement("strong");
	const action = document.createElement("small");
	const arrow = document.createElement("span");
	title.textContent = task.title;
	action.textContent = task.action;
	arrow.textContent = "↗";
	arrow.setAttribute("aria-hidden", "true");
	text.append(title, action);
	link.append(text, arrow);
	list.append(link);
}
const solved = sample.practice.filter(item => item.state === "Solved").length;
document.getElementById("preview-count").textContent = solved + " of " + sample.practice.length + " solved";
const bar = document.getElementById("preview-bar");
bar.max = sample.practice.length;
bar.value = solved;
preview.hidden = false;
