import { securityFetch as fetch } from '../services/securityFetch.js'
import { useEffect, useRef, useState } from "react";
import { Check, Circle, CircleCheck, Eye, EyeOff } from "lucide-react";
import { Button, FormActions } from "@getafe/ui";
import { usePublicConfig } from "../context/PublicConfig";
import { getPasswordPolicyChecks } from "../passwordPolicy";
import ModalDialog from './ModalDialog'
import ModalFrame from './ModalFrame'
import './PasswordChangeModal.css'

function PasswordField({ id, label, value, onChange, autoComplete, visible, onToggle, error, feedback, describedBy, children }) {
  return (
    <div className="password-change-field">
      <label htmlFor={id}>{label}</label>
      <span className="password-input-with-toggle">
        <input
          id={id}
          required
          type={visible ? "text" : "password"}
          autoComplete={autoComplete}
          maxLength={autoComplete === "current-password" ? 1024 : 128}
          value={value}
          aria-invalid={Boolean(error)}
          aria-describedby={describedBy || undefined}
          onChange={(event) => onChange(event.target.value)}
        />
        <button
          type="button"
          className="password-visibility-toggle"
          aria-label={`${visible ? "Hide" : "Show"} ${label.toLowerCase()}`}
          onClick={onToggle}
         data-icon-button="ghost">
          {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
        </button>
      </span>
      {error && <p id={`${id}-error`} className="password-field-error" role="alert">{error}</p>}
      {feedback && <p className={`password-field-feedback ${feedback.tone || ""}`} role="status">{feedback.content}</p>}
      {children}
    </div>
  );
}

export default function PasswordChangeModal({ onClose, returnFocusRef, endpoint = "/api/account/password", requestMethod = "PATCH", passwordField = "newPassword", embedded = false }) {
  const publicConfig = usePublicConfig();
  const minimumLength = Math.max(12, Math.min(128, Number(publicConfig["authentication.passwordMinLength"] || 12)));
  const dialogRef = useRef(null);
  const busyRef = useRef(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [visible, setVisible] = useState({ current: false, new: false, confirm: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState({ current: "", new: "", confirm: "" });
  const [success, setSuccess] = useState(false);
  const checks = getPasswordPolicyChecks(newPassword, minimumLength);
  const passwordMeetsPolicy = checks.length && checks.mixed && checks.symbol && checks.common && checks.size;
  busyRef.current = busy;

  useEffect(() => {
    dialogRef.current?.querySelector('input')?.focus({ preventScroll: true });
  }, []);

  const updateField = (field, value) => {
    setFieldErrors((state) => ({ ...state, [field]: "" }));
    setError("");
    if (field === "current") setCurrentPassword(value);
    if (field === "new") {
      setNewPassword(value);
      setFieldErrors((state) => ({ ...state, new: "", confirm: "" }));
    }
    if (field === "confirm") setConfirmPassword(value);
  };

  const validateFields = () => {
    const nextErrors = { current: "", new: "", confirm: "" };
    if (!currentPassword) nextErrors.current = "Enter your current password.";
    if (!newPassword) nextErrors.new = "Enter a new password.";
    else if (!passwordMeetsPolicy) nextErrors.new = "Use a password that meets all requirements.";
    else if (newPassword === currentPassword) nextErrors.new = "Your new password must be different from your current password.";
    if (!confirmPassword) nextErrors.confirm = "Confirm your new password.";
    else if (newPassword !== confirmPassword) nextErrors.confirm = "Passwords do not match.";
    setFieldErrors(nextErrors);
    const firstInvalid = Object.keys(nextErrors).find((field) => nextErrors[field]);
    if (firstInvalid) document.getElementById({ current: "current-password", new: "new-password", confirm: "confirm-new-password" }[firstInvalid])?.focus();
    return !firstInvalid;
  };

  const submit = async (event) => {
    event.preventDefault();
    if (busyRef.current || success) return;
    setError("");
    if (!validateFields()) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const response = await fetch(endpoint, {
        method: requestMethod,
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "GetafeCitizenPortal",
        },
        body: JSON.stringify({ currentPassword, [passwordField]: newPassword }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (response.status === 429) throw new Error("Too many attempts. Please wait and try again.");
        if (response.status >= 500) throw new Error("Unable to change your password. Please try again.");
        if (response.status === 401 && body.error !== "Current password is incorrect.") {
          throw new Error("Your session has expired. Please sign in again.");
        }
        if (response.status === 401 && body.error === "Current password is incorrect.") {
          setFieldErrors((state) => ({ ...state, current: body.error }));
          return;
        }
        if (response.status === 422 && /different|stronger|requirements|uppercase|special|1,024/i.test(body.error || "")) {
          setFieldErrors((state) => ({ ...state, new: body.error || "Your new password does not meet the password requirements." }));
          return;
        }
        throw new Error(body.error || "Unable to change your password. Please try again.");
      }
      setSuccess(true);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (cause) {
      setError(cause instanceof TypeError ? "Unable to change your password. Please check your connection and try again." : cause.message);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const requirements = [
    [checks.length, `${minimumLength}+ characters`],
    [checks.upperLower, "Upper and lowercase"],
    [checks.number, "A number"],
    [checks.symbol, "A symbol"],
    [checks.common, "Not a common password"],
    // The field stops at 128 characters, so this rule matters only when pasted text breaks it.
    ...(newPassword && !checks.size ? [[false, "128 standard characters or fewer"]] : []),
  ];
  // Say "do not match" only once the text differs, not while it is being typed.
  const confirmFeedback = !confirmPassword || fieldErrors.confirm ? null
    : confirmPassword === newPassword ? { tone: "match", content: <><Check size={14} aria-hidden="true" /> Passwords match</> }
      : newPassword.startsWith(confirmPassword) ? null
        : { tone: "mismatch", content: "Passwords do not match." };
  const header = success
    ? <div className="password-change-success">
      <CircleCheck size={40} aria-hidden="true" />
      <h2 id="password-change-title">Password changed</h2>
      <p role="status">Use your new password the next time you sign in.</p>
    </div>
    : <h2 id="password-change-title">Change password</h2>;
  const fields = (
    <div ref={dialogRef} className="password-change-fields">
      {error && <p className="portal-error" role="alert">{error}</p>}
      <PasswordField
        id="current-password"
        label="Current password"
        value={currentPassword}
        onChange={(value) => updateField("current", value)}
        autoComplete="current-password"
        visible={visible.current}
        error={fieldErrors.current}
        describedBy={fieldErrors.current ? "current-password-error" : undefined}
        onToggle={() => setVisible((state) => ({ ...state, current: !state.current }))}
      />
      <PasswordField
        id="new-password"
        label="New password"
        value={newPassword}
        onChange={(value) => updateField("new", value)}
        autoComplete="new-password"
        visible={visible.new}
        error={fieldErrors.new}
        describedBy={`password-requirements${fieldErrors.new ? " new-password-error" : ""}`}
        onToggle={() => setVisible((state) => ({ ...state, new: !state.new }))}
      >
        <ul id="password-requirements" className="password-requirement-list" aria-label="Password requirements">
          {requirements.map(([met, label]) => (
            <li className={met ? "met" : ""} key={label}>
              {met ? <Check size={14} strokeWidth={2.5} aria-hidden="true" /> : <Circle size={14} aria-hidden="true" />}
              <span>{label}{met && <span className="sr-only"> (met)</span>}</span>
            </li>
          ))}
        </ul>
      </PasswordField>
      <PasswordField
        id="confirm-new-password"
        label="Confirm new password"
        value={confirmPassword}
        onChange={(value) => updateField("confirm", value)}
        autoComplete="new-password"
        visible={visible.confirm}
        error={fieldErrors.confirm}
        feedback={confirmFeedback}
        describedBy={fieldErrors.confirm ? "confirm-new-password-error" : undefined}
        onToggle={() => setVisible((state) => ({ ...state, confirm: !state.confirm }))}
      />
    </div>
  );
  const actions = success
    ? <FormActions primary={<Button key="done" autoFocus onClick={onClose}>Done</Button>} />
    : <FormActions
      secondary={<Button variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>}
      primary={<Button key="submit" type="submit" busy={busy}>{busy ? "Changing…" : "Change password"}</Button>}
    />;

  if (embedded) return (
    <form className="password-change-content" onSubmit={submit} noValidate>
      {header}
      {!success && fields}
      {actions}
    </form>
  );
  return <ModalDialog size="small" themeClass="cms" labelledBy="password-change-title" busy={busy} onClose={onClose} returnFocusRef={returnFocusRef}>
    <ModalFrame as="form" className={`password-change-dialog${success ? " is-done" : ""}`} onSubmit={submit} noValidate header={header} footer={actions}>
      {!success && fields}
    </ModalFrame>
  </ModalDialog>
}
