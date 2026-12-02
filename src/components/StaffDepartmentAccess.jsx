import { useEffect, useId, useRef, useState } from "react";
import { requestJson } from "../services/apiClient";
import { esApi, Feedback } from "./EserviceUI";
import ModalDialog from './ModalDialog'
import ModalFrame from './ModalFrame'
import { Button, FormActions } from '@getafe/ui'

export function CatalogCombobox({ label, placeholder, value, onChange, search, disabled = false }) {
  const id = useId();
  const [query, setQuery] = useState(value?.name || "");
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const typing = useRef(false);
  useEffect(() => { if (!typing.current) setQuery(value?.name || ""); typing.current = false; }, [value]);
  useEffect(() => {
    if (!open || value || disabled) return;
    const controller = new AbortController();
    let current = true;
    setLoading(true);
    setError("");
    setItems([]);
    setActive(-1);
    const timer = setTimeout(() => {
      search(query.trim(), controller.signal).then(result => {
        if (current) setItems(result);
      }).catch(e => {
        if (current && e.name !== "AbortError") setError(e.message);
      }).finally(() => { if (current) setLoading(false); });
    }, 300);
    return () => { current = false; clearTimeout(timer); controller.abort(); };
  }, [query, open, value, disabled, search]);
  useEffect(() => {
    if (active >= 0) document.getElementById(`${id}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active, id]);
  const choose = item => { onChange(item); setOpen(false); setActive(-1); };
  return <div className="es-combobox" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
    <label htmlFor={id}>{label}</label>
    <div className="es-combobox-input">
      <input id={id} role="combobox" autoComplete="off" aria-autocomplete="list"
        aria-expanded={open && !value} aria-controls={`${id}-list`}
        aria-activedescendant={open && active >= 0 ? `${id}-${active}` : undefined}
        aria-describedby={`${id}-status`} disabled={disabled} placeholder={placeholder} value={query}
        onFocus={() => setOpen(true)} onChange={e => { if (value) typing.current = true; onChange(null); setQuery(e.target.value); setOpen(true); }}
        onKeyDown={e => {
          if (e.key === "Escape" || e.key === "Tab") { setOpen(false); setActive(-1); }
          if (["ArrowDown", "ArrowUp"].includes(e.key)) {
            e.preventDefault(); setOpen(true);
            if (items.length) setActive(index => e.key === "ArrowDown" ? (index + 1) % items.length : (index <= 0 ? items.length - 1 : index - 1));
          }
          if (e.key === "Enter" && open) { e.preventDefault(); if (active >= 0 && items[active] && !items[active].disabled) choose(items[active]); }
        }} />
      {(query || value) && <button type="button" className="es-secondary" disabled={disabled} aria-label={`Clear ${label.toLowerCase()}`} onClick={() => { onChange(null); setQuery(""); setOpen(false); document.getElementById(id)?.focus(); }}>Clear</button>}
    </div>
    <div id={`${id}-status`} role="status" className="es-selector-status">{open && !value ? error || (loading ? "Searching…" : !query && label === "Staff member" ? "Enter a name, email, EID, department or position." : !items.length ? "No matches found." : `${items.length} matches`) : value ? `Selected: ${value.name}` : ""}</div>
    {open && !value && <ul id={`${id}-list`} role="listbox" aria-label={`${label} matches`} className="es-combobox-list">
      {items.map((item, index) => <li key={item.id} id={`${id}-${index}`} role="option" aria-selected={active === index} aria-disabled={item.disabled || undefined}
        onMouseDown={e => e.preventDefault()} onClick={() => { if (!item.disabled) choose(item); }}>
        <strong>{item.name}</strong>{item.email && <small>{item.email} · EID {item.eid}</small>}{item.disabled && <small>Already assigned</small>}
      </li>)}
    </ul>}
  </div>;
}
const searchStaff = async (query, signal) => query ? (await requestJson(`/admin/eservices/staff-search?q=${encodeURIComponent(query)}&limit=10`, { signal })).items : [];

export default function StaffDepartmentAccess({ departments = [] }) {
  const [staff, setStaff] = useState(null), [office, setOffice] = useState(null);
  const [memberships, setMemberships] = useState([]), [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false), [busy, setBusy] = useState(false);
  const [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [confirmationError, setConfirmationError] = useState("");
  const [confirmation, setConfirmation] = useState(null);
  const [retry, setRetry] = useState(0);
  const savingAccess = useRef(false);
  useEffect(() => {
    setMemberships([]); setOffice(null); setLoaded(false); setError(""); setNotice("");
    if (!staff) { setLoading(false); return; }
    const controller = new AbortController();
    let current = true;
    setLoading(true);
    requestJson(`/admin/eservices/department-members?user_id=${encodeURIComponent(staff.id)}`, { signal: controller.signal })
      .then(result => { if (current) { setMemberships(result.items); setLoaded(true); } })
      .catch(e => { if (current && e.name !== "AbortError") setError(e.message); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; controller.abort(); };
  }, [staff, retry]);
  const searchOffice = useRef(null);
  // Keep the search function stable across unrelated input renders.
  searchOffice.current = async query => departments.filter(d => d.published !== false && d.name.toLowerCase().includes(query.toLowerCase())).map(d => ({ ...d, disabled: memberships.some(m => m.department_id === d.id) }));
  const stableOfficeSearch = useRef((...args) => searchOffice.current(...args)).current;
  const mutate = async () => {
    const action = confirmation;
    if (!action || savingAccess.current || action.staff.id !== staff?.id) return;
    savingAccess.current = true;
    setBusy(true); setError(""); setConfirmationError(""); setNotice("");
    try {
      await esApi(`/admin/eservices/department-members${action.remove ? "/revoke" : ""}`, "POST", { user_id: action.staff.id, department_id: action.office.id });
      setMemberships(items => action.remove ? items.filter(m => m.department_id !== action.office.id) : [...items, { department_id: action.office.id, department_name: action.office.name }]);
      setOffice(null); setNotice(action.remove ? "Department access removed." : "Department access granted.");
      setConfirmation(null);
    } catch (e) { setConfirmationError(e.message); }
    finally { savingAccess.current = false; setBusy(false); }
  };
  return <section className="es-section es-department-access">
    <h2>Department access</h2>
    <p>Control which municipal offices a staff member can access.</p>
    <Feedback error={error} notice={notice} loading={loading} />
    {staff && error && !loaded && <button className="es-secondary" onClick={() => setRetry(count => count + 1)}>Retry loading access</button>}
    <form className="es-access-form" onSubmit={e => { e.preventDefault(); if (staff && office && loaded && !busy) { setConfirmationError(""); setConfirmation({ staff, office }); } }}>
      <CatalogCombobox label="Staff member" placeholder="Search name, email, EID, department or position…" value={staff} onChange={setStaff} search={searchStaff} disabled={busy} />
      <CatalogCombobox label="Office" placeholder="Search municipal offices…" value={office} onChange={setOffice} search={stableOfficeSearch} disabled={!staff || !loaded || busy} />
      <button disabled={!staff || !office || !loaded || busy || memberships.some(m => m.department_id === office.id)}>Grant department access</button>
    </form>
    {staff && <div className="es-access-existing"><h3>{staff.name}</h3><small>EID {staff.eid}</small><h3>Existing access</h3>
      {loaded && !memberships.length && <p>No department access assigned.</p>}
      <ul>{memberships.map(m => <li key={m.department_id}><span>{m.department_name}</span><button className="es-secondary" disabled={busy} onClick={() => setConfirmation({ staff, remove: true, office: { id: m.department_id, name: m.department_name } })}>Remove<span className="es-sr-only"> access to {m.department_name}</span></button></li>)}</ul>
    </div>}
    {confirmation && <ModalDialog size="small" themeClass="cms" labelledBy="department-access-title" describedBy="department-access-description" busy={busy} onClose={() => setConfirmation(null)}>
      <ModalFrame className="es-access-confirmation" header={<div>
        <h2 id="department-access-title">{confirmation.remove ? "Remove department access" : "Grant department access"}</h2>
        <p id="department-access-description">{confirmation.remove ? "Remove" : "Grant"} <strong>{confirmation.staff.name}</strong> access to <strong>{confirmation.office.name}</strong>.</p>
      </div>} footer={<FormActions
        secondary={<Button variant="secondary" disabled={busy} onClick={() => setConfirmation(null)}>Cancel</Button>}
        {...(confirmation.remove
          ? { destructive: <Button variant="danger" busy={busy} loadingLabel="Saving…" onClick={mutate}>Remove access</Button> }
          : { primary: <Button variant="primary" busy={busy} loadingLabel="Saving…" onClick={mutate}>Grant access</Button> })}
      />}>
        {confirmationError && <p role="alert" className="es-access-confirmation-error">{confirmationError}</p>}
      </ModalFrame>
    </ModalDialog>}
  </section>;
}
