# Better Getafe Terms of Use audit and publication gates

**Status:** Internal repository review, 29 November 2026. This is not legal advice, a municipal approval, or an effective contract.

## What the current application does

- `/legal/terms` renders a public `PublishedPage`; text comes from editable `legal.terms` public configuration. There is no immutable policy version, publication approval workflow, change history, version acknowledgment service, or policy-specific API in the reviewed code.
- Public pages and municipal information can be browsed without an account. Resident authentication supports local registration/login, email verification and recovery, Google OAuth when configured, optional MFA, and sessions. A portal account does not certify residency, citizenship, identity or eligibility.
- Resident features include service applications/requests, appointments, uploaded documents, service messages, privacy requests, payment orders, and manual payment-submission records. Services and fields vary. Payment-order checkout is only available where an administrator has configured a provider with a supported checkout and verified webhook. This does not establish which providers are enabled in production. Payment submissions may require office verification; a submission receipt is not a decision or official receipt.
- Public content includes news, events, announcements, offices, services, public data and weather/advisories. Weather forecasts may use Open-Meteo/MET Norway; official alerts are separately sourced from PAGASA. External sources may be delayed or unavailable.
- AI features are optional/configurable. Source sends resident assistant prompts and up to 16 history turns, plus approved knowledge excerpts, to OpenAI when enabled; Smart Search may send a normalized query. Administrative AI content tools have role controls and generated material requires human review. Production module/provider configuration and provider contractual terms are not visible in source.
- Feedback includes an article feedback endpoint and a CivicTech idea intake. CivicTech submissions are moderated; the UI says they are not emergencies or formal municipal complaints. General contact routes forward submitted fields through configured integrations; the Contact page also links to the external Raise a Ticket site.
- Public Open Data supports dataset browsing/export; confirm dataset-specific licensing before reuse. No general public developer API agreement or developer key portal was found in this review. Public API endpoints exist, but that does not itself establish an API service-level commitment.
- Staff/CMS operations are permission-gated. Reviewed source does not establish a resident-facing appeal process for account restrictions, or an account enforcement policy with notice/review requirements.
- Service availability is not promised by an uptime commitment. Maintenance controls and third-party integrations can affect availability. Do not represent an outage as extending a statutory filing deadline.

## Publication and implementation blockers

1. The Municipality's authorized legal identity, official address, approving authority, service contact and legal escalation channel need confirmation.
2. The Citizen's Charter and each service's current requirements, fees, processing times and fallback channels must be checked by the responsible offices. Do not repeat guessed service standards in these terms.
3. Determine whether a supported online payment provider is currently enabled, identify its approved fees/refund/dispute workflow, and distinguish it from manual payment submissions and treasury-issued official receipts.
4. Confirm provider configuration/agreements for hosting, database, identity, AI, messaging, support, maps/weather and analytics before naming active processors or locations.
5. Legal reviewers must approve electronic submission/acknowledgment/document validity language, content and branding rights, disclaimers, liability, governing law and enforcement powers.
6. Existing terms settings do not support draft/review/approve/publish, immutable versions, acceptance records, change notifications, legal references, or appeal records. Do not claim those features work.
7. No public API usage policy, general enforcement appeal route, verified security-report address, or formal support service level was found.
8. No specific municipal open-data license was verified. Reuse must follow each dataset's actual license and applicable law.
9. This repository review is not a complete service-by-service legal or security audit. Owners must inventory production forms, current ordinances, Citizen's Charter entries, provider contracts and active configuration before approval.

## Official references reviewed

- [Local Government Code, RA 7160 (LawPhil)](https://lawphil.net/statutes/repacts/ra1991/ra_7160_1991.html)
- [Data Privacy Act, RA 10173 (NPC)](https://privacy.gov.ph/data-privacy-act-/)
- [Electronic Commerce Act, RA 8792 (Supreme Court E-Library)](https://elibrary.judiciary.gov.ph/thebookshelf/showdocs/2/3888)
- [Cybercrime Prevention Act, RA 10175 (LawPhil)](https://lawphil.net/statutes/repacts/ra2012/ra_10175_2012.html)
- [Ease of Doing Business and Efficient Government Service Delivery Act, RA 11032 (LawPhil)](https://www.lawphil.net/statutes/repacts/ra2018/ra_11032_2018.html)
- [Intellectual Property Code, RA 8293 (Supreme Court E-Library)](https://elibrary.judiciary.gov.ph/thebookshelf/showdocs/2/4371)
- [National Archives Act, RA 9470 (Senate Legislative Reference Bureau)](https://ldr.senate.gov.ph/legislative%2Bissuances/Republic%20Act%20No.%209470)
- [Code of Conduct and Ethical Standards, RA 6713 (LawPhil)](https://lawphil.net/statutes/repacts/ra1989/ra_6713_1989.html)
- [Magna Carta for Persons with Disability, RA 7277 (Supreme Court E-Library)](https://elibrary.judiciary.gov.ph/thebookshelf/showdocs/2/3140)
- [Filipino Sign Language Act, RA 11106 (NCDA)](https://ncda.gov.ph/disability-laws/republic-acts/ra-11106/)

These references identify laws for municipal counsel to review; their applicability to a specific feature, transaction, document or remedy must be determined by authorized counsel. The Terms cannot waive statutory rights or replace the Citizen's Charter, ordinances, administrative remedies or court processes.
