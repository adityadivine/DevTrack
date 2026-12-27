// ===================== HELPERS =====================

function isValidEmail(email) {
	const regex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
	return regex.test(email);
}

function isStrongPassword(password) {
	const regex = /^(?=.*[A-Za-z])(?=.*\d)[A-Za-z\d]{8,}$/;
	return regex.test(password);
}

function getToken() {
	return localStorage.getItem("token");
}

// ===================== API HANDLER =====================

function fetchWithAuth(url, options = {}) {
	const token = getToken();

	return fetch(url, {
		...options,
		headers: {
			...(options.headers || {}),
			"Authorization": "Bearer " + token
		}
	})
	.then(res => {
		if (res.status === 401) {
			localStorage.removeItem("token");
			window.location.href = "login.html";
			throw new Error("Unauthorized");
		}
		return res.json();
	});
}

// ===================== LOGIN =====================

const form = document.getElementById("login-form");

if (form) {

	const togglePassword = document.getElementById("toggle-password");
	const passwordInput = document.getElementById("password");

	if (togglePassword && passwordInput) {
		togglePassword.addEventListener("click", function () {
			passwordInput.type =
				passwordInput.type === "password" ? "text" : "password";
			togglePassword.textContent =
				passwordInput.type === "text" ? "🙈" : "👁";
		});
	}

	form.addEventListener("submit", function (event) {
		event.preventDefault();

		const email = document.getElementById("email").value.trim();
		const password = document.getElementById("password").value.trim();

		if (!email || !password) {
			alert("Please fill all fields.");
			return;
		}

		if (!isValidEmail(email)) {
			alert("Enter a valid email.");
			return;
		}

		fetch("http://localhost:3000/login", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ email, password })
		})
		.then(res => {
			if (!res.ok) throw new Error("Login failed");
			return res.json();
		})
		.then(data => {
			localStorage.setItem("token", data.token);
			window.location.href = "dashboard.html";
		})
		.catch(() => alert("Invalid credentials"));
	});
}

// ===================== REGISTER =====================

const registerForm = document.getElementById("register-form");

if (registerForm) {

	document.getElementById("email").addEventListener("input", function () {
		document.getElementById("email-error").textContent =
			isValidEmail(this.value) ? "" : "Invalid email format";
	});

	document.getElementById("password").addEventListener("input", function () {
		const error = document.getElementById("password-error");

		if (!this.value) {
			error.textContent = "";
			error.style.color = "#e84118";
			return;
		}

		const strong = isStrongPassword(this.value);
		error.textContent = strong ? "Strong password ✔" : "Weak password";
		error.style.color = strong ? "green" : "#e84118";
	});

	const togglePassword = document.getElementById("toggle-password");
	const passwordInput = document.getElementById("password");

	if (togglePassword && passwordInput) {
		togglePassword.addEventListener("click", function () {
			passwordInput.type =
				passwordInput.type === "password" ? "text" : "password";
			togglePassword.textContent =
				passwordInput.type === "text" ? "🙈" : "👁";
		});
	}

	const toggleConfirm = document.getElementById("toggle-confirm");
	const confirmInput = document.getElementById("confirm-password");

	if (toggleConfirm && confirmInput) {
		toggleConfirm.addEventListener("click", function () {
			confirmInput.type =
				confirmInput.type === "password" ? "text" : "password";
			toggleConfirm.textContent =
				confirmInput.type === "text" ? "🙈" : "👁";
		});
	}

	registerForm.addEventListener("submit", function (event) {
		event.preventDefault();

		const name = document.getElementById("name").value.trim();
		const email = document.getElementById("email").value.trim();
		const password = document.getElementById("password").value.trim();
		const confirmPassword = document.getElementById("confirm-password").value.trim();

		if (!name || !email || !password || !confirmPassword) {
			alert("Please fill all fields.");
			return;
		}

		if (!isValidEmail(email)) {
			document.getElementById("email-error").textContent =
				"Enter a valid email";
			return;
		}

		if (!isStrongPassword(password)) {
			document.getElementById("password-error").textContent =
				"Min 8 chars with letters & numbers";
			return;
		}

		if (password !== confirmPassword) {
			document.getElementById("confirm-error").textContent =
				"Passwords do not match";
			return;
		}

		fetch("http://localhost:3000/register", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ name, email, password })
		})
		.then(() => {
			alert("Registered successfully");
			window.location.href = "login.html";
		});
	});
}

// ===================== PROTECT DASHBOARD =====================

if (window.location.pathname.includes("dashboard.html")) {
	if (!getToken()) {
		window.location.href = "login.html";
	}
}

// ===================== LOGOUT =====================

function logout() {
	localStorage.removeItem("token");
	window.location.href = "login.html";
}

// ===================== DSA =====================

const dsaForm = document.getElementById("dsa-form");

if (dsaForm) {
	dsaForm.addEventListener("submit", function (e) {
		e.preventDefault();

		const data = {
			id: Date.now(),
			problem: document.getElementById("problem").value.trim(),
			platform: document.getElementById("platform").value.trim(),
			difficulty: document.getElementById("difficulty").value
		};

		fetchWithAuth("http://localhost:3000/dsa", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(data)
		}).then(renderDSA);

		dsaForm.reset();
	});
}

// ===================== APPLICATIONS =====================

const appForm = document.getElementById("app-form");

if (appForm) {
	appForm.addEventListener("submit", function (e) {
		e.preventDefault();

		const data = {
			id: Date.now(),
			company: document.getElementById("company").value.trim(),
			role: document.getElementById("role").value.trim(),
			status: document.getElementById("status").value
		};

		fetchWithAuth("http://localhost:3000/applications", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(data)
		}).then(renderApps);

		appForm.reset();
	});
}

// ===================== RENDER =====================

function renderDSA() {
	const list = document.getElementById("dsa-list");
	if (!list) return;

	list.innerHTML = "";

	fetchWithAuth("http://localhost:3000/dsa").then(data => {
		const total = document.getElementById("total-dsa");
		const empty = document.getElementById("dsa-empty");
		const countLabel = document.getElementById("dsa-count-label");
		if (total) total.textContent = data.length;
		if (countLabel) countLabel.textContent = data.length;
		if (empty) empty.style.display = data.length ? "none" : "block";
		data.forEach(item => {

			const li = document.createElement("li");
			li.className = "data-row dsa-row";

			const problemName = document.createElement("span");
			problemName.className = "entry-primary";
			problemName.textContent = item.problem;

			const platformName = document.createElement("span");
			platformName.className = "entry-secondary";
			platformName.textContent = item.platform;

			const difficulty = document.createElement("span");
			difficulty.className = `entry-badge badge-${item.difficulty.toLowerCase()}`;
			difficulty.textContent = item.difficulty;

			const actions = document.createElement("span");
			actions.className = "row-actions";

			const edit = document.createElement("button");
			edit.textContent = "Edit";
			edit.setAttribute("aria-label", `Edit ${item.problem}`);

			const del = document.createElement("button");
			del.textContent = "Delete";
			del.className = "delete-action";
			del.setAttribute("aria-label", `Delete ${item.problem}`);

			del.onclick = () =>
				fetchWithAuth(`http://localhost:3000/dsa/${item.id}`, {
					method: "DELETE"
				}).then(renderDSA);

			edit.onclick = () =>
				fetchWithAuth(`http://localhost:3000/dsa/${item.id}`, {
					method: "PUT",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						problem: prompt("Problem:", item.problem),
						platform: prompt("Platform:", item.platform),
						difficulty: prompt("Difficulty:", item.difficulty)
					})
				}).then(renderDSA);

			actions.append(edit, del);
			li.append(problemName, platformName, difficulty, actions);
			list.appendChild(li);
		});
	});
}

function renderApps() {
	const list = document.getElementById("app-list");
	if (!list) return;

	list.innerHTML = "";

	fetchWithAuth("http://localhost:3000/applications").then(data => {
		const total = document.getElementById("total-apps");
		const empty = document.getElementById("app-empty");
		const countLabel = document.getElementById("apps-count-label");
		if (total) total.textContent = data.length;
		if (countLabel) countLabel.textContent = data.length;
		if (empty) empty.style.display = data.length ? "none" : "block";
		data.forEach(item => {

			const li = document.createElement("li");
			li.className = "data-row app-row";

			const companyRole = document.createElement("span");
			companyRole.className = "entry-primary";
			companyRole.textContent = item.company;
			const role = document.createElement("small");
			role.textContent = item.role;
			companyRole.appendChild(role);

			const statusBadge = document.createElement("span");
			statusBadge.className = `entry-badge badge-${item.status.toLowerCase()}`;
			statusBadge.textContent = item.status;

			const actions = document.createElement("span");
			actions.className = "row-actions";

			const edit = document.createElement("button");
			const del = document.createElement("button");

			edit.textContent = "Edit";
			del.textContent = "Delete";
			del.className = "delete-action";
			edit.setAttribute("aria-label", `Edit ${item.company} application`);
			del.setAttribute("aria-label", `Delete ${item.company} application`);

			del.onclick = () =>
				fetchWithAuth(`http://localhost:3000/applications/${item.id}`, {
					method: "DELETE"
				}).then(renderApps);

			edit.onclick = () =>
				fetchWithAuth(`http://localhost:3000/applications/${item.id}`, {
					method: "PUT",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						company: prompt("Company:", item.company),
						role: prompt("Role:", item.role),
						status: prompt("Status:", item.status)
					})
				}).then(renderApps);

			actions.append(edit, del);
			li.append(companyRole, statusBadge, actions);
			list.appendChild(li);
		});
	});
}

// ===================== INIT =====================

if (getToken() && document.getElementById("dsa-list")) {
	renderDSA();
}

if (getToken() && document.getElementById("app-list")) {
	renderApps();
}

// ===================== GOOGLE LOGIN =====================

window.onload = function () {

	const el = document.getElementById("google-btn");
	if (!el) return;

	google.accounts.id.initialize({
		client_id: "687404951517-hjh5oo43hd3mlbba5j2gnn5d1149i01n.apps.googleusercontent.com",
		callback: handleGoogleLogin
	});

	google.accounts.id.renderButton(el, {
		theme: "outline",
		size: "large"
	});
};

function handleGoogleLogin(response) {

	const googleToken = response.credential;

	fetch("http://localhost:3000/auth/google", {
		method: "POST",
		headers: {
			"Content-Type": "application/json"
		},
		body: JSON.stringify({ token: googleToken })
	})
	.then(res => {
		if (!res.ok) throw new Error("Google login failed");
		return res.json();
	})
	.then(data => {
		localStorage.setItem("token", data.token);
		window.location.href = "dashboard.html";
	})
	.catch(() => alert("Google login failed"));
}

// ===================== DARK MODE =====================
// Toggle dark mode and save preference in localStorage
document.addEventListener("DOMContentLoaded", () => {

	const toggleBtn = document.getElementById("theme-toggle");

	// load saved theme
	if (localStorage.getItem("theme") === "dark") {
		document.body.classList.add("dark");
	}

	if (!toggleBtn) return;

	const setThemeLabel = isDark => {
		const icon = toggleBtn.querySelector("span");
		if (icon) {
			icon.textContent = isDark ? "☼" : "◐";
		} else {
			toggleBtn.textContent = isDark ? "☀️" : "🌙";
		}
		toggleBtn.setAttribute("aria-label", isDark ? "Switch to light mode" : "Switch to dark mode");
	};

	setThemeLabel(document.body.classList.contains("dark"));

	toggleBtn.addEventListener("click", () => {

		document.body.classList.toggle("dark");

		const isDark = document.body.classList.contains("dark");

		setThemeLabel(isDark);
		localStorage.setItem("theme", isDark ? "dark" : "light");

	});
});