import { supabase } from "./lib/supabaseClient.js";
import {
  STAFF_TABLE,
  findStaffByEmail,
  hashPassword,
  recordLoginHistory,
  setSession,
  verifyPassword,
} from "./lib/authSession.js";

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
const recoveryEmailInput = $("recovery-email");
const sendOtpBtn = $("send-otp-btn");
const otpInput = $("otp-code");
const verifyOtpBtn = $("verify-otp-btn");
const resendOtpBtn = $("resend-otp-btn");
const newPassword = $("new-password");
const confirmPassword = $("confirm-password");

let recoveryEmail = "";
let recoveryStaff = null;

function showError(id, message) {
  const el = $(id);
  if (!el) return;
  el.textContent = message;
  el.hidden = !message;
}

function showStep(step) {
  ["login", "forgot-email", "otp", "password"].forEach((name) => {
    const section = $(`step-${name}`);
    if (section) section.hidden = name !== step;
  });
  $("brand").classList.toggle("compact", step !== "login");
  if (step === "forgot-email" && recoveryEmailInput) recoveryEmailInput.focus();
  if (step === "otp" && otpInput) otpInput.focus();
  if (step === "password" && newPassword) newPassword.focus();
}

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
    staff_image: staff.staff_image ?? null,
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
recoveryEmailInput.addEventListener("input", () => showError("forgot-email-error", ""));

// Strip any spaces / non-digits when typing or pasting OTP (supports 6–10 digits, e.g. 8-digit Supabase codes)
otpInput.addEventListener("input", () => {
  const cleaned = otpInput.value.replace(/\D/g, "").slice(0, 10);
  if (otpInput.value !== cleaned) otpInput.value = cleaned;
  verifyOtpBtn.disabled = cleaned.length < 6;
  showError("otp-error", "");
});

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

// Back buttons
document.querySelectorAll("[data-back]").forEach((button) => {
  button.addEventListener("click", () => {
    const target = button.dataset.back;
    if (target === "login") {
      $("forgot-email-form").reset();
      $("otp-form").reset();
      $("password-form").reset();
      verifyOtpBtn.disabled = true;
      updatePasswordState();
      showError("forgot-email-error", "");
      showError("otp-error", "");
      showError("password-error", "");
      showError("login-error", "");
    }
    showStep(target);
  });
});

// Open Forgot Password (Step 1: Email)
$("forgot").addEventListener("click", () => {
  showError("login-error", "");
  showError("forgot-email-error", "");
  recoveryEmailInput.value = emailInput.value.trim();
  showStep("forgot-email");
});

// Step 1: Send recovery OTP via Supabase Auth
async function sendRecoveryOtp(targetEmail, buttonEl, errorId) {
  const cleanEmail = targetEmail.trim();
  if (!cleanEmail) {
    showError(errorId, "Please enter your email address.");
    return false;
  }

  buttonEl.disabled = true;
  const prevLabel = buttonEl.textContent;
  buttonEl.textContent = "Sending...";
  showError(errorId, "");

  try {
    // Look up matching staff record (best-effort so staff_management password_hash stays synced too)
    try {
      recoveryStaff = await findStaffByEmail(cleanEmail);
    } catch {
      recoveryStaff = null;
    }

    const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail);
    if (error) {
      showError(errorId, error.message);
      return false;
    }

    recoveryEmail = cleanEmail;
    $("otp-target-email").textContent = cleanEmail;
    otpInput.value = "";
    verifyOtpBtn.disabled = true;
    showError("otp-error", "");
    return true;
  } catch (err) {
    console.error("Send OTP failed:", err);
    showError(errorId, err.message || "Could not send verification code. Please try again.");
    return false;
  } finally {
    buttonEl.disabled = false;
    buttonEl.textContent = prevLabel;
  }
}

$("forgot-email-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const ok = await sendRecoveryOtp(recoveryEmailInput.value, sendOtpBtn, "forgot-email-error");
  if (ok) showStep("otp");
});

resendOtpBtn.addEventListener("click", async () => {
  if (!recoveryEmail) {
    showStep("forgot-email");
    return;
  }
  await sendRecoveryOtp(recoveryEmail, resendOtpBtn, "otp-error");
});

// Step 2: Verify OTP via Supabase Auth
$("otp-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const cleanToken = otpInput.value.replace(/\D/g, "");
  if (cleanToken.length < 6) {
    showError("otp-error", "Please enter the full verification code from your email.");
    return;
  }

  verifyOtpBtn.disabled = true;
  verifyOtpBtn.textContent = "Verifying...";
  showError("otp-error", "");

  try {
    const { error } = await supabase.auth.verifyOtp({
      email: recoveryEmail.trim(),
      token: cleanToken,
      type: "recovery",
    });

    if (error) {
      showError("otp-error", error.message);
      return;
    }

    $("password-form").reset();
    updatePasswordState();
    showStep("password");
  } catch (err) {
    console.error("OTP verification failed:", err);
    showError("otp-error", err.message || "Invalid or expired verification code. Please try again.");
  } finally {
    verifyOtpBtn.disabled = otpInput.value.replace(/\D/g, "").length < 6;
    verifyOtpBtn.textContent = "Verify Code";
  }
});

// Step 3: Save new password (Supabase Auth + staff_management sync)
$("password-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!allRequirementsMet()) return showError("password-error", "Please meet all five password requirements.");
  if (newPassword.value !== confirmPassword.value) return showError("password-error", "The passwords do not match.");

  const saveBtn = $("save");
  saveBtn.disabled = true;
  saveBtn.textContent = "Updating...";
  showError("password-error", "");

  try {
    const { error: authError } = await supabase.auth.updateUser({
      password: newPassword.value,
    });
    if (authError) {
      showError("password-error", authError.message);
      return;
    }

    // Keep staff_management.password_hash in sync for staff login
    if (recoveryStaff && recoveryStaff.staff_id != null) {
      const hashed = await hashPassword(newPassword.value);
      const { error: staffErr } = await supabase
        .from(STAFF_TABLE)
        .update({
          password_hash: hashed,
          updated_at: new Date().toISOString(),
        })
        .eq("staff_id", recoveryStaff.staff_id);
      if (staffErr) console.warn("Staff password_hash sync warning:", staffErr.message);
    }

    alert("Password updated successfully! You can now log in.");
    emailInput.value = recoveryEmail;
    passwordInput.value = "";
    $("forgot-email-form").reset();
    $("otp-form").reset();
    $("password-form").reset();
    updatePasswordState();
    showStep("login");
    passwordInput.focus();
  } catch (err) {
    console.error("Password update failed:", err);
    showError("password-error", err.message || "Could not update password. Please try again.");
  } finally {
    saveBtn.disabled = false;
    saveBtn.textContent = "Reset Password";
  }
});

// Login Form Submission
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
