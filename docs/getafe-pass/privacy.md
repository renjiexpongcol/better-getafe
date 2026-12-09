# Getafe Pass privacy and governance requirements

This is an engineering and governance checklist, not legal advice or a determination that a proposed use is lawful. The municipality's DPO and legal personnel must approve actual purposes, lawful bases, notices, sharing, retention and safeguards before collection or production activation.

## Governance decisions before collection

For each processing purpose, record the personal information controller and processors, responsible department, affected people, exact fields, source, recipients, lawful basis, necessity/proportionality, resident notice, access roles, retention and disposal, cross-border processing, security measures, data-subject rights, incident owner and review date. Government data sharing should be covered by approved data-sharing agreements. Do not treat a single account registration consent as blanket authorization for every agency purpose.

## Data minimization

- General account: IdP subject, display/name components as needed, verified contact method and account status. Date of birth, address, photo, national ID, biometrics and sensitive data are not mandatory.
- Residency: use PSGC codes and collect street/purok only when an approved service requires it; separate factual residency status from account identity.
- Verification: collect only evidence required by the approved level/process. Record reviewer decision and evidence reference; avoid duplicating document content into logs or downstream apps.
- Applications receive only the minimal allowlisted fields for an approved purpose and period. No complete resident object, universal scope or direct DB copy.
- QA/test data: synthetic or irreversibly masked; QA role cannot query real resident records.

## Rights and notices

Provide clear multilingual notices that identify the controller, purposes, categories, recipients, retention, contact point, rights and complaint channel. Build access/correction workflows, profile-change review, objection/withdrawal where applicable, privacy complaint and portability/disposal handling subject to legal limitations and retention obligations. Show residents which apps accessed which categories for which stated purpose, without exposing protected staff/security detail.

The current API directly corrects preferred name and can synchronize email/mobile values already verified by the configured identity provider. Contact synchronization accepts no value from the caller; it requires signed verified claims, a separate approved purpose, and stores prior/new contact values and verification flags in restricted append-only history. It does not deliver verification challenges. No retention period for this history has been approved; use synthetic values only until the DPO/legal owner sets a schedule and disposal/hold procedure. Legal-name, date-of-birth, and residency corrections still need verification or human review workflows.

## Retention and deletion

Define specific schedules by category and trigger. Verification documents should expire/delete on a reviewed schedule, including blob versions, quarantine, temporary copies, backups and processor copies. Audit data must use a separate approved retention. Legal hold must be explicit and auditable. Deletion must be secure and verified; no indefinite retention for possible future use. Keep a deletion tombstone/lineage only where lawful and necessary.

## Children, sensitive data and assisted registration

Before supporting minors, DPO/legal must approve lawful basis, notice/guardian process, age-appropriate presentation, safeguarding and recovery rules. Sensitive personal information has additional statutory conditions and safeguards; do not add health, disability, social welfare, biometric, government ID or scholarship status fields to general profile without a specific approved purpose. Assisted registration must verify staff identity/authorization, explain notice, minimize exposure, issue receipt/recovery path and prevent staff from choosing resident credentials.

## Impact assessment and sharing governance

Complete a privacy impact assessment before pilot. Review system scale, vulnerable populations, unique identity linkage, duplicate detection, document collection, QR scanning, profiling, cross-agency access, cloud processors, cross-border hosting and breach consequences. Execute department agreements that set data purpose, data categories, responsibilities, access controls, onward sharing, retention, breach handling, audit and exit. Review annually and on material change.

## Legal references

- [Republic Act No. 10173 — Data Privacy Act of 2012](https://privacy.gov.ph/data-privacy-act/)
- [Implementing Rules and Regulations](https://privacy.gov.ph/implementing-rules-regulations-data-privacy-act-2012/)
- [NPC Circular No. 2023-04 — Guidelines on Consent](https://privacy.gov.ph/wp-content/uploads/2023/11/NPC-Circular-No.-2023-04_Guidelines-on-Consent_07Nov2023.pdf)

The cited NPC rules expressly distinguish lawful bases and include government-agency data-sharing safeguards; the final application of current law and issuances to each municipal purpose must be reviewed by the DPO and counsel.
