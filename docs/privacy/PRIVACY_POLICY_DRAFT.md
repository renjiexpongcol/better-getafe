# Better Getafe Privacy Policy — review draft

> **DRAFT FOR MUNICIPAL DPO, RECORDS OFFICER AND LEGAL REVIEW — NOT APPROVED OR EFFECTIVE.** This draft must not replace the currently approved public notice until the publication gates in `PRIVACY_AUDIT.md` are completed. Bracketed items are publication blockers, not text to publish as promises.

**Proposed version:** 0.1 (review draft)  
**Effective date:** Not assigned  
**Last reviewed:** 29 November 2026 (code and source review only)  
**Approving authority:** [Municipal Head / delegated approving authority — confirm]

## 01. Introduction and privacy commitment

The Municipality of Getafe, Bohol (“Municipality”) operates Better Getafe as a digital access point for municipal information and selected online services. This notice explains the personal information processed by the portal and its configured services, why it is processed, and how to ask the Municipality about it. The Municipality should publish this notice only after its Data Protection Officer (DPO), records officer and legal reviewer confirm the processing register, lawful bases, retention schedule, supplier arrangements and contact details.

## 02. Scope and applicability

This notice covers the Better Getafe website, resident and employee sign-in, online municipal services, public search, optional analytics and AI features, communications, and administrative operations that are verified in the deployed portal. It does not govern a third-party website or ticket form after a person follows an external link; that service's own privacy notice also applies. Service-specific notices should supplement this notice at the point where information is collected.

## 03. Personal Information Controller

**Proposed controller:** Municipality of Getafe, Province of Bohol, Philippines. The Municipality must confirm the legal identity and official address that should appear here.  
**DPO:** [Name/title and monitored official contact to be supplied and verified by the Municipality.]  
Until those details are approved, residents may use the Municipality's official [Contact page](https://better-getafe.vercel.app/contact) to ask how to reach the responsible privacy officer. That page currently links to an external support ticket service; do not send passwords, authentication codes or unnecessary sensitive information in a support ticket.

## 04. Definitions and terminology

“Personal information” and “sensitive personal information” have the meanings in Republic Act No. 10173 (Data Privacy Act, or DPA). “Processing” includes collection, recording, storage, use, disclosure, restriction and disposal. “Privileged information” is information protected by applicable evidentiary privilege; it is not a synonym for information that is merely confidential. “Pseudonymized” data can still be linked to a person using additional information and remains personal data. Data should be called “anonymous” only when a person is no longer identifiable by reasonably available means. “Controller” and “processor” roles must be determined from actual contracts and decisions for each service, not inferred from vendor names.

## 05. Information we collect

Depending on the feature used, the portal may process: account identity and contact details (name, email, account ID, mobile number); residential/profile information (barangay and address); authentication data (password hashes, verification/MFA state and session identifiers); account preferences and profile image; municipal application, appointment, settlement or service-request details and uploaded supporting files; technical and security information (request time, browser or device details when supplied, IP/request data in operational controls and logs); usage events and search interactions; AI questions, conversation history submitted with a request, generated output and feedback; newsletter email/subscription status; in-app contact messages; and staff account, employee and permission data. Data required by a particular service must be explained in that service's own notice. Avoid entering sensitive personal information unless the service asks for it and the Municipality confirms it is needed.

## 06. How we collect information

Information is collected directly when a person creates or uses an account, submits a service form, uploads a file, searches, asks the AI assistant, subscribes to email updates, or contacts the Municipality. Google sign-in receives the verified profile fields returned by Google, including email and potentially name and picture. The application also generates session, security, request and limited usage records. External helpdesk forms collect information directly on the helpdesk provider's website after the person follows the Contact link.

## 07. How we use your information

The code shows information used to create and authenticate accounts; provide resident profiles and municipal workflows; route and review applications, appointments, uploads and settlement requests; respond to support or contact messages; deliver requested newsletter communications; return search results; answer AI requests using retrieved public municipal content; measure eligible public-page and service interactions; and protect, troubleshoot and audit the portal. The Municipality should tie each use to a documented municipal function and prohibit incompatible reuse.

## 08. Legal basis for processing

The DPO and legal reviewer must record the applicable DPA basis for each purpose before approval. Likely candidates for review include legal obligation or performance of a public authority's mandate for official functions and records; steps requested by an individual and administration of an online service; valid consent only for optional processing that genuinely relies on consent; and a documented assessment for any legitimate-interest basis that is legally available. Consent is not the universal basis for government processing. Sensitive personal information requires a specific lawful condition under the DPA. The Municipality must publish its approved basis per activity in a final processing table; this draft does not decide it.

## 09. Resident accounts and digital identity

Resident accounts use name, email, a portal account identifier and password credential. Google sign-in, when configured, redirects to Google and requests the `openid`, `email` and `profile` scopes; the server checks the returned email verification flag and may store a profile picture. Google authenticates the Google identity; the portal creates and manages its own resident account. The portal supports password recovery, verification codes, optional MFA and signed API session cookies. Google-created accounts may be sent through onboarding to add profile, address, mobile and password details. The portal code includes account deletion-request review, but not automatic deletion of all linked records. Account closure does not itself delete records that must be retained as official municipal records.

## 10. Municipal services and transactions

When a resident submits an application or other online request, the portal processes the submitted details, status, related communications and supporting documents to route the request to the responsible municipal function and let the resident follow progress. The data fields and recipients vary by service. Before each service goes live, the responsible office must document its precise fields, whether each is required, the lawful basis, disclosures to offices or barangays, records classification, retention and disposal schedule, and a concise on-form notice. The portal's service catalog or availability does not guarantee eligibility or approval.

## 11. Artificial intelligence and automated processing

Optional AI functions in the codebase include a resident assistant, AI-assisted search, CMS content generation, translation and other administrative modules controlled by AI settings. The currently implemented resident assistant sends the question and up to the last 16 user/assistant history messages to the configured OpenAI API when enabled. It retrieves approved knowledge-base excerpts and supplies those as context. Smart Search can send the search query to OpenAI. AI usage records include module, model, status, token counts, duration and request identifiers; the resident-assistant source reviewed does not store a conversation transcript in its usage table. The `ai_content_generations` history table stores metadata such as action, tone and publication status, not the prompt or output; generated text may later be saved to a separate CMS content record. Which modules are enabled in production must be confirmed before publication.

The Municipality has not verified provider-side prompt retention, model-training use, abuse monitoring, human review, processing locations, zero-retention settings or contractual protections for the active OpenAI account. This notice therefore makes no promise that provider-side processing is zero-retention or excluded from training. Do not enter sensitive personal information into an AI feature. AI output may be incomplete or wrong; it is informational, not a municipal decision, legal opinion or eligibility determination. Authorized personnel must make and review consequential decisions affecting permits, benefits, assistance, enforcement or legal rights. A short contextual notice should appear before a resident's first AI submission. AI must use approved public sources and must not reveal private resident records or unpublished/restricted content.

## 12. Website usage and analytics

The first-party analytics implementation can count eligible public page/content views, broad viewport category, source category, service-journey steps, search-result interactions, dataset activity and selected announcement/navigation interactions. The current code sends an allowlisted event schema and the current page notice says raw search terms, full URLs, query strings, raw referrers, IP addresses and user IDs are excluded from these visitor analytics events; this distinction does not apply to all operational logs or to a query separately sent to optional AI Smart Search. Analytics is gated by a server setting and a browser preference, but new visitors currently default to analytics enabled unless they opt out. The Municipality must have the DPO approve the lawful basis and preference design before carrying this description into an effective policy.

Operational reliability, security, authentication and audit logs are separate from optional website analytics and can include request identifiers, event/action categories, account-related identifiers or IP data. Vercel runtime/request log retention depends on deployed account settings and plan; the Municipality must obtain and approve those details. Analytics reports count interactions, not people. Removing names alone would not make an identifiable record anonymous.

## 13. Search and personalization

The portal processes search terms to return information. Where AI Smart Search is enabled, a normalized query can also be transmitted to OpenAI to expand search terms and optionally summarize approved sources. The browser analytics schema is allowlisted and does not include raw typed terms, but separate search-service or security records must be reviewed before making a broader no-retention claim. No behavioral advertising profile or cross-site visitor identifier was verified in the code review. Search and personalization retention and lawful basis require DPO approval.

## 14. Cookies and similar technologies

The verified application cookies include: `getafe_session` for authentication; `google_oauth_state` for short-lived OAuth state protection; `getafe_password_reset` for a short-lived password-reset flow; and `getafe_cache` for a public-cache preference. Production authentication cookies are HttpOnly and Secure, with SameSite settings and API paths defined in source. Local storage contains the cookie/cache/analytics preference record; some public cache entries use session storage. Analytics events are submitted to the portal endpoint and are not stored in an analytics cookie. The exact duration for each cookie and a complete deployed third-party cookie/script scan remain to be confirmed. Essential authentication/security storage cannot be switched off while using the related feature.

## 15. Communications and notifications

The portal can send account verification, password-reset, sign-in and service notifications through the configured email service, and in-app notifications for service activity. Notification channels and preferences vary by feature. A deployment may configure email or optional SMS delivery; the active provider and message retention must be verified. The Municipality should distinguish service/transaction notices from optional announcements and provide preference controls only where withdrawal does not disable a legally required or operationally necessary notice.

## 16. Customer support and helpdesk

The public Contact page currently links to Raise a Ticket at `better-getafe.raiseaticket.com`. The handoff is external; information entered into that ticket form is processed by the support provider under its own configuration and terms. The Municipality must verify the provider agreement, controller/processor roles, data location, subprocessors, retention, deletion, security terms and an approved privacy notice before representing it as a processor. Do not submit passwords, MFA codes or unnecessary sensitive documents to support.

## 17. Third-party services and integrations

Code verifies integrations with Vercel hosting/functions, PostgreSQL via the Supabase adapter, configured Azure Blob Storage, Redis-compatible session/state services, OpenAI for optional AI, Google OAuth and reCAPTCHA when configured, and the external Raise a Ticket site linked from Contact. Email/SMS, Discord and other integration-hub services are configurable or optional and must be listed only when verified active in production. A code reference does not prove a provider is enabled, identify its contracted role, or prove a particular region or safeguard. Before publication the Municipality must inventory live providers, data fields, official privacy links, contracts, subprocessors and transfer safeguards.

For review, provider public privacy information includes [Vercel](https://vercel.com/legal/privacy-notice), [Supabase](https://supabase.com/privacy), [Microsoft](https://www.microsoft.com/en-us/privacy/privacystatement), [OpenAI](https://openai.com/policies/privacy-policy/), [Google](https://policies.google.com/privacy), [Redis](https://redis.io/legal/privacy-policy/) and [Raiseaticket security and compliance information](https://raiseaticket.com/security). These links describe the vendors' own statements; they do not prove which account terms, processor agreements, regions or settings apply to Better Getafe. The public privacy notice configured on the actual Raiseaticket portal must be separately reviewed.

## 18. Cloud infrastructure and data hosting

The application source is configured for Vercel deployment, PostgreSQL/Supabase database connections, Azure media storage and Redis-backed production session state. Actual account regions and failover, storage encryption, provider support access, backups and contractual residency terms are not established by source code. The Municipality should publish verified processing locations and processor arrangements only after checking the deployed accounts and agreements. Some services or providers may process data outside the Philippines; international transfer details remain unverified for this draft.

## 19. Data sharing and disclosure

Information may be accessed by municipal personnel whose official functions require it, by the municipal office responsible for a submitted service, and by contracted providers acting under verified instructions. Disclosure to another government agency, barangay office, regulator or law-enforcement body must have an applicable legal basis and be limited to what is necessary. The Municipality must document role-based access, data-sharing agreements where required, and controls that prevent unrestricted employee access. This draft does not establish that any particular inter-agency agreement is in place.

## 20. International data transfers

Vercel hosting and the external AI, identity, helpdesk or communications services may process information in locations outside the Philippines, depending on account configuration and provider operations. Exact locations and transfer safeguards were not verified in source. The Municipality must complete the live provider and contract review, identify any overseas recipients and safeguards, and add accurate details before approving this section.

## 21. Data retention and disposal

The portal's source review did not locate an approved retention schedule for account records, municipal applications and files, AI content, search records, audit/security logs, support tickets, newsletter records, backups or privacy requests. The current analytics notice states event receipts are removed after 7 days and usage aggregates retained up to 13 months. Source cleanup code assigns 7-day expiry to search-submission receipts and makes daily-rollup retention configurable from 1 to 36 months (default 13); the production value, cleanup execution and backup deletion must be verified. The Municipality must approve schedules with the records officer and apply the National Archives of the Philippines Act and valid retention/disposal authorities. Records subject to archival obligations, legal holds, audit or active proceedings may not be erased merely because an account closes. No other retention duration should be published until approved.

## 22. Information security

Source code shows signed sessions, HttpOnly/Secure production session cookies, password hashing, encrypted MFA secrets, selected server-side session checks, API permission and ownership checks, origin/CSRF controls on selected changes, rate limiting and no-store behavior on private endpoints. These are application controls, not a complete security assurance. The Municipality must assess encryption at rest across every provider, access reviews, backups/disaster recovery, staff training, physical security, vulnerability management, device controls, incident response and vendor safeguards before making broader claims. No system can be described as completely secure.

## 23. Children's privacy

Public information can be viewed without creating a resident account. Some municipal services may involve information about a minor or family member when required for the service. The code review did not establish a blanket age restriction or a general parental-consent workflow; do not invent one. Each responsible office must identify the lawful authority and guardian/representative safeguards for services involving minors and collect only what that service requires.

## 24. Public records and open data

The portal publishes municipal announcements, service information, public officials' information and open-data material. Public availability does not make every personal detail suitable for disclosure. Responsible offices must review authority, necessity, redaction and re-identification risk before publishing records or datasets. AI retrieval and public APIs should use approved public material and must not expose private applications, resident profiles, restricted drafts or unpublished records.

## 25. Your privacy rights

Subject to the DPA and applicable exceptions, individuals may have rights to be informed, access, object, rectify, erasure or blocking, data portability, damages and to lodge a complaint with the National Privacy Commission. Rights may be exercised by an authorized representative where the law allows; identity verification may be needed. The NPC's official [data-subject-rights guide](https://privacy.gov.ph/data-subject-rights/) explains these rights. A request does not override laws requiring retention of official records.

## 26. Privacy preferences and consent

The current browser preference interface lets a visitor change functional preference, public cache and analytics settings; analytics opt-out stops eligible visitor-event collection, while essential authentication/security storage remains necessary. The saved preference is stored in local browser storage. The code defaults analytics to on for visitors without a saved choice; that configuration and its lawful basis require DPO approval. No portal-wide preference for AI processing or a versioned consent ledger was verified. A privacy notice acknowledgement must not be treated as consent to unrelated purposes.

## 27. Personal data breaches

The Municipality must maintain procedures to detect, contain, investigate, document and respond to security incidents, determine whether a personal-data breach is notifiable, and notify the NPC and affected individuals when required by the DPA and applicable NPC rules. The exact response team and public reporting channel must be approved and verified. Do not promise a notification period beyond the applicable rule or imply that a technical log alone constitutes a complete incident-response program.

## 28. External websites and embedded content

Links to Raise a Ticket, Google sign-in, social networks, maps, weather/data providers and other external sites may cause a browser to communicate directly with those providers. Their own privacy notices and terms apply to their processing. The Municipality should inventory embeds and network requests and explain when leaving Better Getafe before publication. A third-party privacy policy does not replace the Municipality's responsibilities for data it controls.

## 29. Changes to this Privacy Policy

The Municipality should assign a version number, publication and effective dates, approving authority and summary to every approved amendment. Material changes should be communicated to affected residents where appropriate. Renewed consent is required only when the underlying processing relies on consent and the change requires it; acknowledgement of a policy is not blanket consent. The repository currently stores editable `legal.privacy` settings but does not show an immutable approved-version workflow, so version history and approval claims must wait until implemented and operational.

## 30. Contact information and Data Protection Officer

**Privacy/DPO contact:** [Municipality to provide a verified, monitored official contact.]  
**Postal address:** [Municipality to confirm.]  
**General support:** Use the official [Contact page](https://better-getafe.vercel.app/contact); it currently hands off to Raise a Ticket. Do not include credentials or MFA codes.  
The Municipality must confirm how to route a privacy request or suspected incident to the DPO without requiring a resident to disclose more information than necessary.

## 31. Policy version history

| Version | Status | Date | Change | Approval |
| --- | --- | --- | --- | --- |
| 0.1 | Review draft only; not effective | 29 November 2026 | Prepared from a repository code review; contains explicit unverified items and publication gates. | None — DPO, records and legal approval required |

## References for reviewer

- [Data Privacy Act of 2012 (NPC)](https://privacy.gov.ph/DATA-PRIVACY-ACT/)
- [DPA Implementing Rules and Regulations (NPC)](https://privacy.gov.ph/implementing-rules-regulations-data-privacy-act-%202012/)
- [NPC data subject rights](https://privacy.gov.ph/data-subject-rights/)
- [NPC security guidance including Circular 2023-06](https://privacy.gov.ph/npc-issues-circulars-to-strengthen-personal-data-protection-in-ph/)
- [NPC breach reporting](https://privacy.gov.ph/pips-and-pics/breach-reporting/)
- [National Archives of the Philippines Act (RA 9470, Senate LRB)](https://ldr.senate.gov.ph/legislative%2Bissuances/Republic%20Act%20No.%209470)
- [Electronic Commerce Act (RA 8792, Supreme Court E-Library)](https://elibrary.judiciary.gov.ph/thebookshelf/showdocs/2/3888)
