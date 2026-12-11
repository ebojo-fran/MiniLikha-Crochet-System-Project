import { supabase } from "./lib/supabaseClient.js";
import {
  STAFF_TABLE,
  findStaffByEmail,
  hashPassword,
  recordLoginHistory,
  setSession,
  verifyPassword,
} from "./lib/authSession.js";

const defaultSecurityQuestions = [
  { question: "What is your favorite color?", answer: "pink" },
  { question: "What is your pet's name?", answer: "mochi" },
  { question: "What city were you born in?", answer: "bacolod" },
  { question: "What is your favorite food?", answer: "pasta" },
  { question: "What was your first school?", answer: "central" },
];

const passwordRequirements = [
  { label: "Minimum of 8 characters", test: (v) => v.length >= 8 },
  { label: "1 uppercase letter (A–Z)", test: (v) => /[A-Z]/.test(v) },
  { label: "1 lowercase letter (a–z)", test: (v) => /[a-z]/.test(v) },
  { label: "1 number (0–9)", test: (v) => /[0-9]/.test(v) },
  { label: "1 special character (!@#$%^&*._-)", test: (v) => /[!@#$%^&*._-]/.test(v) },
];

const $ = (id) => document.getElementById(id);
const emailInput = $("email");
const passwordInput = $("password");
const loginSubmit = $("login-submit");
const newPassword = $("new-password");
const confirmPassword = $("confirm-password");

let activeSecurityQuestions = defaultSecurityQuestions;
let answerInputs = [];
let recoveryStaff = null;

function showError(id, message) {
  const el = $(id);
  if (!el) return;
  el.textContent = message;
  el.hidden = !message;
}

function showStep(step) {
  ["login", "questions", "choice", "password"].forEach((name) => {
    $(`step-${name}`).hidden = name !== step;
  });
  $("brand").classList.toggle("compact", step !== "login");
  if (step === "questions" && answerInputs[0]) answerInputs[0].focus();
}

function renderSecurityQuestions(questions, isDemo) {
  const form = $("questions-form");
  form.querySelectorAll(".sq-row").forEach((node) => node.remove());

  activeSecurityQuestions = questions;
  answerInputs = questions.map((item, index) => {
    const row = document.createElement("div");
    row.className = "sq-row";
    const label = document.createElement("label");
    const input = document.createElement("input");
    label.className = "label small";
    label.htmlFor = input.id = `security-answer-${index}`;
    label.textContent = `${index + 1}. ${item.question}`;
    input.className = "input";
    input.type = "text";
    input.required = true;
    input.addEventListener("input", () => {
      showError("questions-error", "");
      $("verify").disabled = answerInputs.some((a) => !a.value.trim());
    });
    row.append(label, input);
    $("demo").before(row);
    return input;
  });

  $("demo").hidden = !isDemo;
  $("demo-answers").textContent = isDemo ? questions.map((item) => item.answer).join(", ") : "";
  $("verify").disabled = true;
}

renderSecurityQuestions(defaultSecurityQuestions, true);

async function completeSignIn(staff) {
  const historyRow = await recordLoginHistory({
    staffId: staff.staff_id,
    status: "Successful",
  });

  setSession({
    staff_id: staff.staff_id,
    staff_code: staff.staff_code ?? null,
    full_name: staff.full_name ?? "",
    email: staff.email,
    position: staff.position ?? "",
    login_id: historyRow?.login_id ?? null,
    logged_in_at: historyRow?.logged_in_at ?? new Date().toISOString(),
  });

  window.location.href = "Dashboard/Dashboard.html";
}

// Password checklist
const ruleItems = passwordRequirements.map((rule) => {
  const li = document.createElement("li");
  li.innerHTML =
    '<span class="dot"><svg fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="3" d="M5 13l4 4L19 7"/></svg></span>';
  li.append(rule.label);
  $("rules").append(li);
  return li;
});

const allRequirementsMet = () => passwordRequirements.every((r) => r.test(newPassword.value));

function updatePasswordState() {
  passwordRequirements.forEach((rule, i) => ruleItems[i].classList.toggle("met", rule.test(newPassword.value)));
  $("save").disabled = !allRequirementsMet() || !confirmPassword.value;
  showError("password-error", "");
}
newPassword.addEventListener("input", updatePasswordState);
confirmPassword.addEventListener("input", updatePasswordState);

emailInput.addEventListener("input", () => showError("login-error", ""));
passwordInput.addEventListener("input", () => showError("login-error", ""));

// Show / hide password
document.querySelectorAll(".toggle").forEach((button) => {
  button.addEventListener("click", () => {
    const input = button.parentElement.querySelector("input");
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    button.setAttribute("aria-label", show ? "Hide password" : "Show password");
    button.querySelector("use").setAttribute("href", show ? "#i-eye-off" : "#i-eye");
  });
});

// Navigation
document.querySelectorAll("[data-back]").forEach((button) => {
  button.addEventListener("click", () => {
    if (button.dataset.back === "login") {
      $("questions-form").reset();
      $("password-form").reset();
      $("verify").disabled = true;
      updatePasswordState();
      showError("questions-error", "");
      showError("login-error", "");
    }
    showStep(button.dataset.back);
  });
});

$("forgot").addEventListener("click", async () => {
  const email = emailInput.value.trim();
  showError("login-error", "");
  if (!email) {
    showError("login-error", "Enter your email address first to recover your account.");
    emailInput.focus();
    return;
  }

  try {
    const staff = await findStaffByEmail(email);
    if (!staff) {
      showError("login-error", "No staff account found with that email address.");
      return;
    }
    recoveryStaff = staff;
    const dbQuestions = Array.isArray(staff.security_questions)
      ? staff.security_questions.filter((q) => q && q.question && q.answer)
      : [];
    if (dbQuestions.length > 0) {
      renderSecurityQuestions(dbQuestions, false);
    } else {
      renderSecurityQuestions(defaultSecurityQuestions, true);
    }
    showStep("questions");
  } catch (err) {
    console.error("Account lookup failed:", err);
    showError("login-error", "Could not verify account right now. Please try again.");
  }
});

$("to-password").addEventListener("click", () => showStep("password"));

$("to-dashboard").addEventListener("click", async () => {
  if (!recoveryStaff) {
    showStep("login");
    return;
  }
  const btn = $("to-dashboard");
  btn.disabled = true;
  try {
    await completeSignIn(recoveryStaff);
  } catch (err) {
    console.error("Failed to sign in:", err);
    btn.disabled = false;
    showStep("login");
    showError("login-error", "Could not complete sign in. Please try again.");
  }
});

// Form submissions
$("step-login").addEventListener("submit", async (event) => {
  event.preventDefault();
  const email = emailInput.value.trim();
  const password = passwordInput.value;

  showError("login-error", "");
  if (!email || !password) {
    showError("login-error", "Please enter both your email address and password.");
    return;
  }

  loginSubmit.disabled = true;
  loginSubmit.textContent = "Signing in...";

  try {
    const staff = await findStaffByEmail(email);
    if (!staff) {
      showError("login-error", "Invalid email address or password.");
      return;
    }

    const valid = await verifyPassword(password, staff.password_hash);
    if (!valid) {
      try {
        await recordLoginHistory({ staffId: staff.staff_id, status: "Failed" });
      } catch (logErr) {
        console.warn("Could not record failed login attempt:", logErr);
      }
      showError("login-error", "Invalid email address or password.");
      return;
    }

    await completeSignIn(staff);
  } catch (err) {
    console.error("Login error:", err);
    showError("login-error", "Unable to sign in right now. Please check your connection and try again.");
  } finally {
    loginSubmit.disabled = false;
    loginSubmit.textContent = "Sign In";
  }
});

$("questions-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const match = activeSecurityQuestions.every(
    (item, i) => answerInputs[i].value.trim().toLocaleLowerCase() === String(item.answer).trim().toLocaleLowerCase()
  );
  if (!match) return showError("questions-error", "One or more answers are incorrect. Please try again.");
  showError("questions-error", "");
  showStep("choice");
});

$("password-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!allRequirementsMet()) return showError("password-error", "Please meet all five password requirements.");
  if (newPassword.value !== confirmPassword.value) return showError("password-error", "The passwords do not match.");
  if (!recoveryStaff) return showStep("login");

  const saveBtn = $("save");
  saveBtn.disabled = true;
  saveBtn.textContent = "Saving...";
  showError("password-error", "");

  try {
    const hashed = await hashPassword(newPassword.value);
    const { error } = await supabase
      .from(STAFF_TABLE)
      .update({
        password_hash: hashed,
        updated_at: new Date().toISOString(),
      })
      .eq("staff_id", recoveryStaff.staff_id);

    if (error) throw error;
    recoveryStaff.password_hash = hashed;
    await completeSignIn(recoveryStaff);
  } catch (err) {
    console.error("Password update failed:", err);
    showError("password-error", "Could not update password. Please try again.");
    saveBtn.disabled = false;
    saveBtn.textContent = "Save Password & Continue";
  }
});
