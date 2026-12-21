// ═══════════════════════════════════════
// LOGIN PAGE — login.js
// ═══════════════════════════════════════

const API_BASE = "/api";

const LOGIN_SQLI_PATTERNS = [
  /\bUNION\s+(?:ALL\s+)?(?:\/\*[\s\S]*?\*\/\s*)?SELECT\b/i,
  /;\s*(?:SELECT|INSERT|UPDATE|DELETE|DROP|TRUNCATE|ALTER|CREATE|GRANT|REVOKE|EXEC(?:UTE)?|CALL|COPY|DO)\b/i,
  /(?:['"`]|\))\s*(?:OR|AND)\s+(?:['"`]?[A-Za-z0-9_]+['"`]?\s*(?:=|!=|<>|LIKE|ILIKE)\s*['"`]?[A-Za-z0-9_]+|TRUE\b|FALSE\b)/i,
  /(?:['"`]\s*;\s*--|^\s*['"`]\s*--|['"`]\s*--(?:\s|$))/i,
  /\b(?:PG_SLEEP|SLEEP|WAITFOR\s+DELAY|BENCHMARK|DBMS_PIPE\.RECEIVE_MESSAGE|XP_CMDSHELL)\s*\(/i,
  /\b(?:INFORMATION_SCHEMA\.(?:TABLES|COLUMNS|SCHEMATA|ROUTINES)|PG_CATALOG\.|SQLITE_MASTER)\b/i
];

function hasSqlInjectionInput(val) {
  if (typeof val !== "string" || val.length < 3) return false;
  return LOGIN_SQLI_PATTERNS.some((re) => re.test(val));
}

document.addEventListener("input", (e) => {
  const el = e.target;
  if (!el || (el.tagName !== "INPUT" && el.tagName !== "TEXTAREA")) return;
  if (el.type === "password" || el.type === "file") return;
  if (typeof el.value === "string" && el.value.includes("\u0000")) {
    el.value = el.value.replace(/\u0000/g, "");
  }
  if (hasSqlInjectionInput(el.value)) {
    el.setCustomValidity("Unsafe SQL syntax is not allowed in input fields.");
  } else {
    el.setCustomValidity("");
  }
}, true);

document.addEventListener("submit", (e) => {
  const form = e.target;
  if (!form || !form.querySelectorAll) return;
  const fields = form.querySelectorAll("input:not([type='password']):not([type='file']), textarea");
  for (const field of fields) {
    if (hasSqlInjectionInput(field.value || "")) {
      e.preventDefault();
      e.stopImmediatePropagation();
      field.setCustomValidity("Unsafe SQL syntax is not allowed in input fields.");
      field.reportValidity();
      return;
    }
  }
}, true);

// Check if already logged in or session expired
function checkAuthAndRedirect() {
  const token = localStorage.getItem("erp_token");
  if (token) {
    try {
      const user = JSON.parse(localStorage.getItem("erp_user") || "null");
      if (user && user.role !== "superadmin") {
        const expiresAt = parseInt(localStorage.getItem("erp_session_expires_at") || "0", 10);
        if (expiresAt && Date.now() >= expiresAt) {
          localStorage.removeItem("erp_token");
          localStorage.removeItem("erp_user");
          localStorage.removeItem("erp_session_expires_at");
          sessionStorage.setItem("erp_session_expired", "Your session has expired due to 10 minutes of inactivity. Please sign in again.");
          return;
        }
      }
    } catch (e) {}
    window.location.replace("/admin/dashboard.html");
  }
}
checkAuthAndRedirect();
window.addEventListener("pageshow", checkAuthAndRedirect);

// Display session expired warning if redirected due to timeout
(function showSessionExpiryNotice() {
  const expiredMsg = sessionStorage.getItem("erp_session_expired");
  if (expiredMsg) {
    sessionStorage.removeItem("erp_session_expired");
    window.addEventListener("DOMContentLoaded", () => {
      const errorEl = document.getElementById("errorMessage");
      if (errorEl) {
        errorEl.textContent = expiredMsg;
        errorEl.style.display = "block";
        errorEl.style.color = "#f59e0b";
        errorEl.style.background = "rgba(245, 158, 11, 0.12)";
        errorEl.style.border = "1px solid rgba(245, 158, 11, 0.35)";
        errorEl.style.padding = "10px 14px";
        errorEl.style.borderRadius = "8px";
        errorEl.style.marginBottom = "14px";
        errorEl.style.fontSize = "13px";
        errorEl.style.fontWeight = "500";
      }
    });
  }
})();

// Theme Switcher Logic
(function initTheme() {
  const themeToggleBtn = document.getElementById("themeToggleBtn");
  const savedTheme = localStorage.getItem("erp_theme") || "dark";

  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("erp_theme", theme);
    if (themeToggleBtn) {
      themeToggleBtn.textContent = theme === "dark" ? "☀️" : "🌙";
    }
  }

  applyTheme(savedTheme);

  if (themeToggleBtn) {
    themeToggleBtn.addEventListener("click", function () {
      const currentTheme = document.documentElement.getAttribute("data-theme") || "dark";
      const newTheme = currentTheme === "dark" ? "light" : "dark";
      applyTheme(newTheme);
    });
  }
})();

// Toggle password visibility
const togglePasswordBtn = document.getElementById("togglePassword");
if (togglePasswordBtn) {
  togglePasswordBtn.addEventListener("click", function () {
    const input = document.getElementById("password");
    const isPassword = input.type === "password";
    input.type = isPassword ? "text" : "password";
    this.textContent = isPassword ? "🙈" : "👁️";
  });
}

// Login form submission
document.getElementById("loginForm").addEventListener("submit", async function (e) {
  e.preventDefault();
  const errorEl = document.getElementById("errorMessage");
  const btn = document.getElementById("loginBtn");
  const btnText = btn.querySelector(".btn-text");
  const btnLoader = btn.querySelector(".btn-loader");

  const username = document.getElementById("username").value.trim();
  const password = document.getElementById("password").value;

  if (!username || !password) {
    errorEl.textContent = "Please enter username and password";
    return;
  }

  errorEl.textContent = "";
  errorEl.style.color = "";
  errorEl.style.background = "";
  errorEl.style.border = "";
  errorEl.style.padding = "";
  btn.disabled = true;
  btnText.textContent = "Signing in...";
  btnLoader.style.display = "inline";

  try {
    const res = await fetch(`${API_BASE}/auth/login`, {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        "X-Erp-Session-Mode": "httponly"
      },
      body: JSON.stringify({ username, password }),
    });

    const data = await res.json();

    if (!res.ok || !data.success) {
      throw new Error(data.error || "Login failed");
    }

    // Store opaque marker when HttpOnly cookie session is active (keeps raw JWT out of localStorage / XSS reach)
    localStorage.setItem("erp_token", data.cookie_auth ? "__httponly__" : (data.token || "__httponly__"));
    localStorage.setItem("erp_user", JSON.stringify(data.user));
    if (data.companies && data.companies.length > 0) {
      localStorage.setItem("erp_companies", JSON.stringify(data.companies));
    }

    // Set 10-minute session expiry for all users except superadmin
    if (data.user && data.user.role !== "superadmin") {
      const sessionSeconds = data.session_timeout_seconds || 600; // 10 minutes default
      const expiresAt = Date.now() + (sessionSeconds * 1000);
      localStorage.setItem("erp_session_expires_at", expiresAt.toString());
    } else {
      localStorage.removeItem("erp_session_expires_at");
    }
    sessionStorage.removeItem("erp_session_expired");
    try {
      sessionStorage.removeItem("erp_notif_perm_prompted");
      sessionStorage.removeItem("erp_notif_digest_done");
      sessionStorage.setItem("erp_just_logged_in", "1");
    } catch (_) {}

    // Redirect to dashboard
    window.location.replace("/admin/dashboard.html");
  } catch (err) {
    errorEl.textContent = err.message || "Login failed. Please try again.";
  } finally {
    btn.disabled = false;
    btnText.textContent = "Sign In";
    btnLoader.style.display = "none";
  }
});

// Initialize Database Button Listener
const initDbBtn = document.getElementById("initDbBtn");
const setupStatus = document.getElementById("setupStatus");

if (initDbBtn) {
  initDbBtn.addEventListener("click", async function () {
    if (setupStatus) {
      setupStatus.style.display = "block";
      setupStatus.className = "setup-status loading";
      setupStatus.innerHTML = "⏳ Initializing database tables and seeding superadmin...";
    }

    initDbBtn.disabled = true;

    try {
      const res = await fetch(`${API_BASE}/setup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        throw new Error(data.details || data.error || "Database setup failed");
      }

      if (setupStatus) {
        setupStatus.className = "setup-status success";
        setupStatus.innerHTML = `
          <div style="font-weight: 700; margin-bottom: 4px;">✅ Database Initialized Successfully!</div>
          <div>${data.message || "Tables created/migrated."}</div>
          ${data.default_login ? `
            <div style="margin-top: 8px; font-size: 12px; opacity: 0.95;">
              🔑 <strong>Superadmin Credentials:</strong><br>
              Username: <code>${data.default_login.username}</code><br>
              Password: <code>${data.default_login.password}</code>
            </div>
          ` : ''}
        `;
      }

      // Auto-fill username if available
      if (data.default_login && data.default_login.username) {
        const usernameInput = document.getElementById("username");
        if (usernameInput && !usernameInput.value) {
          usernameInput.value = data.default_login.username;
        }
      }
    } catch (err) {
      if (setupStatus) {
        setupStatus.className = "setup-status error";
        setupStatus.innerHTML = `❌ <strong>Setup Error:</strong> ${err.message || "Failed to connect to /api/setup"}`;
      }
    } finally {
      initDbBtn.disabled = false;
    }
  });
}

// ═══════════════════════════════════════
// FORGOT PASSWORD & EMAIL OTP RESET FLOW
// ═══════════════════════════════════════
(function initForgotPasswordFlow() {
  const loginForm = document.getElementById("loginForm");
  const fpPanel = document.getElementById("forgotPasswordPanel");
  const forgotLink = document.getElementById("forgotPasswordLink");
  const backLink = document.getElementById("backToLoginLink");

  const fpIdentifyForm = document.getElementById("fpIdentifyForm");
  const fpResetForm = document.getElementById("fpResetForm");
  const fpIdentifierInp = document.getElementById("fpIdentifier");
  const fpEmailGroup = document.getElementById("fpEmailGroup");
  const fpEmailHint = document.getElementById("fpEmailHint");
  const fpEmailInp = document.getElementById("fpEmail");
  const fpSendOtpBtn = document.getElementById("fpSendOtpBtn");
  const fpSentBanner = document.getElementById("fpSentBanner");
  const fpOtpInp = document.getElementById("fpOtpCode");
  const fpNewPassInp = document.getElementById("fpNewPassword");
  const fpConfirmPassInp = document.getElementById("fpConfirmPassword");
  const fpResetSubmitBtn = document.getElementById("fpResetSubmitBtn");
  const fpResendOtpBtn = document.getElementById("fpResendOtpBtn");
  const fpChangeAccountBtn = document.getElementById("fpChangeAccountBtn");
  const fpMsgBox = document.getElementById("fpMessageBox");
  const toggleFpNewPass = document.getElementById("toggleFpNewPass");

  if (!loginForm || !fpPanel || !forgotLink) return;

  let activeIdentifier = "";
  let activeEmail = "";

  function setFpMessage(msg, isSuccess = false) {
    if (!fpMsgBox) return;
    fpMsgBox.textContent = msg || "";
    fpMsgBox.classList.toggle("is-success", Boolean(isSuccess));
  }

  function resetFpWizard() {
    if (fpIdentifyForm) fpIdentifyForm.style.display = "block";
    if (fpResetForm) fpResetForm.style.display = "none";
    if (fpEmailGroup) fpEmailGroup.style.display = "none";
    if (fpEmailInp) { fpEmailInp.value = ""; fpEmailInp.required = false; }
    if (fpOtpInp) fpOtpInp.value = "";
    if (fpNewPassInp) fpNewPassInp.value = "";
    if (fpConfirmPassInp) fpConfirmPassInp.value = "";
    if (fpSendOtpBtn) fpSendOtpBtn.textContent = "Continue & Send OTP";
    activeEmail = "";
    setFpMessage("");
  }

  forgotLink.addEventListener("click", () => {
    const prefill = (document.getElementById("username")?.value || "").trim();
    resetFpWizard();
    if (fpIdentifierInp && prefill) fpIdentifierInp.value = prefill;
    loginForm.style.display = "none";
    fpPanel.style.display = "block";
    fpIdentifierInp?.focus();
  });

  backLink?.addEventListener("click", () => {
    fpPanel.style.display = "none";
    loginForm.style.display = "block";
    const errEl = document.getElementById("errorMessage");
    if (errEl) errEl.textContent = "";
    if (activeIdentifier && document.getElementById("username")) {
      document.getElementById("username").value = activeIdentifier;
    }
    resetFpWizard();
  });

  fpIdentifierInp?.addEventListener("input", () => {
    if (fpEmailGroup && fpEmailGroup.style.display !== "none") {
      fpEmailGroup.style.display = "none";
      if (fpEmailInp) { fpEmailInp.value = ""; fpEmailInp.required = false; }
      if (fpSendOtpBtn) fpSendOtpBtn.textContent = "Continue & Send OTP";
    }
    setFpMessage("");
  });

  toggleFpNewPass?.addEventListener("click", function () {
    if (!fpNewPassInp) return;
    const isPw = fpNewPassInp.type === "password";
    fpNewPassInp.type = isPw ? "text" : "password";
    this.textContent = isPw ? "🙈" : "👁️";
  });

  fpChangeAccountBtn?.addEventListener("click", () => {
    resetFpWizard();
    fpIdentifierInp?.focus();
  });

  async function requestForgotOtp(useEmail = "") {
    const identifier = (fpIdentifierInp?.value || "").trim();
    if (!identifier) {
      setFpMessage("Please enter your Username, Email, or Phone number.");
      return;
    }
    activeIdentifier = identifier;
    setFpMessage("");
    fpSendOtpBtn.disabled = true;
    const origText = fpSendOtpBtn.textContent;
    fpSendOtpBtn.textContent = "Sending OTP...";

    try {
      const payload = { identifier };
      if (useEmail) payload.email = useEmail;

      const res = await fetch(`${API_BASE}/auth?action=forgot-password-init`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const data = await res.json();

      if (!res.ok || !data.success) {
        throw new Error(data.error || "Unable to initiate password reset.");
      }

      if (data.needs_email) {
        fpEmailGroup.style.display = "block";
        fpEmailInp.required = true;
        fpEmailHint.textContent = data.is_superadmin
          ? "No email is registered for this superadmin account. Enter an authorized Inspenox admin email (info@inspenox.in / inspenox@gmail.com) to receive the OTP:"
          : "No email address is registered in DB for this username. Please enter your email address to receive the OTP:";
        fpSendOtpBtn.textContent = "📧 Send OTP to Email";
        fpEmailInp.focus();
        return;
      }

      activeEmail = useEmail;
      fpIdentifyForm.style.display = "none";
      fpResetForm.style.display = "block";
      fpSentBanner.textContent = `✅ ${data.message || `OTP sent to ${data.masked_email}`}`;
      fpOtpInp?.focus();
    } catch (err) {
      setFpMessage(err.message || "Failed to send OTP.");
      fpSendOtpBtn.textContent = origText;
    } finally {
      fpSendOtpBtn.disabled = false;
    }
  }

  fpIdentifyForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    const isAskingEmail = fpEmailGroup && fpEmailGroup.style.display !== "none";
    const typedEmail = isAskingEmail ? (fpEmailInp?.value || "").trim() : "";
    if (isAskingEmail && !typedEmail) {
      setFpMessage("Please enter your email address.");
      fpEmailInp?.focus();
      return;
    }
    requestForgotOtp(typedEmail);
  });

  fpResendOtpBtn?.addEventListener("click", async () => {
    if (!activeIdentifier) return;
    fpResendOtpBtn.disabled = true;
    setFpMessage("Resending OTP...", true);
    try {
      const res = await fetch(`${API_BASE}/auth?action=forgot-password-init`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: activeIdentifier, ...(activeEmail ? { email: activeEmail } : {}) })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Resend failed");
      fpSentBanner.textContent = `✅ Fresh OTP sent to ${data.masked_email || "your email"}!`;
      setFpMessage("");
    } catch (err) {
      setFpMessage(err.message);
    } finally {
      fpResendOtpBtn.disabled = false;
    }
  });

  fpResetForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const otpCode = (fpOtpInp?.value || "").trim();
    const newPassword = fpNewPassInp?.value || "";
    const confirmPassword = fpConfirmPassInp?.value || "";

    if (!otpCode) {
      setFpMessage("Please enter the 6-digit OTP sent to your email.");
      return;
    }
    if (newPassword.length < 6) {
      setFpMessage("New password must be at least 6 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setFpMessage("New password and confirm password do not match.");
      return;
    }

    setFpMessage("");
    fpResetSubmitBtn.disabled = true;
    fpResetSubmitBtn.textContent = "Resetting...";

    try {
      const res = await fetch(`${API_BASE}/auth?action=forgot-password-reset`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier: activeIdentifier,
          otp_code: otpCode,
          new_password: newPassword,
          confirm_password: confirmPassword
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to reset password.");
      }

      setFpMessage(data.message || "Password reset successfully! Redirecting to Sign In...", true);
      setTimeout(() => {
        fpPanel.style.display = "none";
        loginForm.style.display = "block";
        const uInp = document.getElementById("username");
        const pInp = document.getElementById("password");
        if (uInp && activeIdentifier) uInp.value = activeIdentifier;
        if (pInp) { pInp.value = ""; pInp.focus(); }
        const errEl = document.getElementById("errorMessage");
        if (errEl) {
          errEl.style.color = "#10b981";
          errEl.textContent = "✅ Password reset! Sign in with your new password.";
        }
        resetFpWizard();
      }, 1200);
    } catch (err) {
      setFpMessage(err.message || "Failed to reset password.");
    } finally {
      fpResetSubmitBtn.disabled = false;
      fpResetSubmitBtn.textContent = "✅ Reset Password";
    }
  });
})();
