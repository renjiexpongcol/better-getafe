// Built-in text for the public Privacy Policy and Terms of Use. Write for
// visitors: say what is collected, why and what they can do. Leave out how the
// website is built or secured. Update POLICY_UPDATED whenever the text changes.
//
// Text format: a blank line starts a new paragraph, lines that begin with "- "
// form a list, and [label](/path) makes a link.
export const POLICY_UPDATED = 'December 27, 2026'

const makeSections = entries => entries.map(([title, text, references]) => ({ title, text, body: text, references }))

const DATA_PRIVACY_ACT = { label: 'Data Privacy Act of 2012 (RA 10173)', url: 'https://lawphil.net/statutes/repacts/ra2012/ra_10173_2012.html' }

export const privacyPolicySections = makeSections([
  ['Our commitment', `The Municipality of Getafe, Bohol (“the Municipality”, “we”) respects your privacy. This policy explains what personal information we collect through Better Getafe, why we collect it, and the choices and rights you have.

It covers our public pages, resident accounts, online services, reports, newsletter and AI assistant. We follow the Data Privacy Act of 2012 and its rules.

You can read public pages without an account and without telling us who you are.`, [DATA_PRIVACY_ACT]],
  ['Information we collect', `We collect only what a service needs:

- Account details: your name, email address and password, and any contact details, address or photo you add to your profile.
- Requests and applications: the information you enter, the documents you upload, and our messages with you about your request.
- Reports and corrections: your name, email address and what you tell us.
- Newsletter: your email address.
- Google sign-in, if you choose it: your name, email address and profile picture. We never receive your Google password.
- Basic records of visits and sign-ins, such as the date, your type of browser and your internet address. We use these to protect your account and the website.

Fields marked required are needed for the service. You may leave the others blank.`],
  ['How we use your information', `We use your information to:

- create and protect your account;
- process your applications, requests and reports;
- send you codes, updates and important notices;
- send the newsletter, if you subscribed;
- keep records that the law requires;
- improve our services and prevent misuse.

We do not sell your information or use it for advertising.`],
  ['Why we are allowed to use it', `We use personal information to carry out the Municipality’s public duties, to follow the law, and to provide the services you ask for.

For optional services, such as the newsletter, we ask for your consent. You may withdraw it at any time. This does not affect what was lawfully done before.`],
  ['Sharing your information', `We share your information only when needed:

- with municipal staff who handle your request;
- with service providers that help us run this website and our support desk, and only for that work;
- with other government offices or authorities, when the law requires or allows it.

Some service providers may process information outside the Philippines. We remain responsible for the information they handle for us.`],
  ['The AI assistant', `The Getafe AI Assistant and AI search are optional. When you use them, your question and recent messages in the same chat are sent to an outside AI provider so that it can prepare an answer. The provider handles them under its own terms.

We do not keep the text of your chat. Please do not enter passwords, codes, ID numbers, bank details, health information or other private details.

If you use voice input, your browser turns your speech into text and may send the recording to the company that makes the browser.

The assistant gives general information only. It does not decide on any application or request.`],
  ['Visitor statistics', `We count visits to our public pages so that we can improve them. A service provider does this for us. The counts show details such as the page, the website you came from, your country and your type of device. They do not identify you, and they do not include your name, your search words or what you type in a form.

You can turn this off at any time on the [Cookie Policy](/legal/cookies) page.`],
  ['Messages from us', `We send messages that a service needs, such as verification codes, security notices and updates about your request. You can manage optional notifications in your account settings.

Every newsletter has an unsubscribe link.`],
  ['How long we keep your information', `We keep your information only for as long as we need it for the service or the law requires it.

Applications, permits, payment records and official letters may be government records. We may need to keep them even after you close your account.`],
  ['Keeping your information safe', `We take reasonable steps to protect your information, and only authorized people may use it. No website can promise complete security, so please use a strong password, keep your codes private and sign out on shared devices.

If a data breach puts you at real risk of serious harm, we will notify you and the National Privacy Commission as the law requires.`],
  ['Children and other people', `A parent, guardian or authorized representative should help a child use our services.

Please give us another person’s information only if they agreed or you are allowed to act for them.`],
  ['Your rights', `Under the Data Privacy Act, you have the right to:

- be informed about how your information is used;
- see the information we hold about you;
- correct information that is wrong;
- object to its use;
- ask us to delete or block it;
- get a copy in a common electronic format;
- claim damages if a violation of your rights harmed you;
- file a complaint with the National Privacy Commission.

Some rights have limits. For example, we cannot delete a record that the law requires us to keep. If we cannot do what you ask, we will explain why.`, [{ label: 'National Privacy Commission: your rights', url: 'https://privacy.gov.ph/data-subject-rights/' }]],
  ['How to make a request', `If you have an account, open [Settings](/app/settings) to ask us to delete your eligible information or close your account.

For any other request, or if you have no account, email support@better-getafe.raiseaticket.com or [send a support ticket](https://better-getafe.raiseaticket.com/support/#/newticket). Write “Privacy request” in the subject and tell us what you need. Please do not send passwords or copies of your ID in your first message.

We may ask you to confirm who you are before we act on your request.`],
  ['Public records', `Some documents sent to a government office may become public records and may be released when the law allows it. We protect personal details as the law requires.`],
  ['Other websites', `Our pages may link to or show content from other websites, such as Facebook. Their own privacy policies apply when you use them.`],
  ['Changes and contact', `If we change this policy, we will post the new version and its date on this page.

For questions about your privacy, email support@better-getafe.raiseaticket.com and address your message to the Data Protection Officer.`],
])

export const termsOfUseSections = makeSections([
  ['Welcome to Better Getafe', `Better Getafe is the online portal of the Municipality of Getafe, Bohol (“the Municipality”, “we”). These terms apply when you use our public pages, resident accounts, online services and AI assistant. By using them, you agree to follow these terms.

A service may have its own rules, which also apply. Nothing here takes away the rights that Philippine law gives you.`],
  ['Your account', `You can read public pages without an account. Some services ask you to sign in. If you create an account:

- give correct information and keep it up to date;
- use your own name;
- keep your password and codes private;
- sign out on shared devices;
- tell us right away if you think someone else has used your account.

If you act for another person, we may ask for proof that you are allowed to.`],
  ['Applications and requests', `Give complete and truthful information, and upload only the documents that are asked for. False information may have consequences under the law.

A reference number means that we received your request. It does not mean that your request is approved. The responsible office reviews it, may ask for more documents, and makes the decision.

If your request is denied, you may use the review or appeal process for that service.`],
  ['Requirements, fees and payments', `Requirements, fees and processing times follow the Citizen’s Charter, ordinances and other official rules. If something on this website is different, the official rules apply.

Pay only through the channels given by the responsible office, and keep your official receipt. A status shown on this website is not an official receipt unless the office says so.`],
  ['Electronic documents', `The law recognizes many electronic documents and signatures, but some services still need an original document or a personal visit. Please check the service page or ask the office.`, [{ label: 'Electronic Commerce Act (RA 8792)', url: 'https://lawphil.net/statutes/repacts/ra2000/ra_8792_2000.html' }]],
  ['The AI assistant', `The AI assistant gives general information to help you. Its answers may be wrong, incomplete or out of date, and some may come from websites that the Municipality does not run. They are not legal advice or an official decision.

Please confirm important details with the responsible office. Do not enter private information or use the assistant for anything unlawful.`],
  ['Emergencies', `Do not rely on this website in an emergency. Call 911 or a number on the [Emergency Hotlines](/emergency-hotlines) page, and follow the instructions of the authorities.`],
  ['Using the website properly', `Please do not:

- break the law or violate another person’s rights;
- pretend to be someone else or send false information;
- enter, or try to enter, accounts or areas that are not yours;
- upload harmful files or disrupt the website;
- collect other people’s personal information.

If you notice a security problem, please report it to us privately and do not share it publicly.`],
  ['What you send us', `What you send us remains yours, and you must have the right to share it. You allow us to use it to handle your request, keep required records and protect our services.

We may remove material that is unlawful, harmful or unrelated to the service. If you send a suggestion, we may use it to improve the website.`],
  ['Using our content', `Unless a page says otherwise, content on this website is in the public domain. Under Philippine law, you need approval from the government office that made a work before you use it for profit.

Photos, logos and other material from other people or organizations remain theirs. Do not use the municipal seal or our content to suggest that the Municipality supports you or your product.`, [{ label: 'Intellectual Property Code (RA 8293), Section 176', url: 'https://lawphil.net/statutes/repacts/ra1997/ra_8293_1997.html' }]],
  ['Other websites', `We may link to or show content from other websites. Their own terms apply, and we are not responsible for their content.`],
  ['Privacy and cookies', `Our [Privacy Policy](/legal/privacy) explains how we handle your personal information. Our [Cookie Policy](/legal/cookies) explains cookies and how to change your choices.`],
  ['Accuracy and availability', `We work to keep this website correct and available, but some information may be late or incomplete, and services may pause for maintenance. For anything official, use the latest official document or ask the responsible office.

A problem with this website does not extend a legal deadline unless the authorities say so.`],
  ['Accessibility', `Everyone should be able to use this website. If something is hard to use, tell us through the [Contact page](/contact) and we will try to help you another way.`],
  ['Limiting or closing accounts', `We may limit or close an account to protect it, stop misuse or follow the law. Where we can, we will tell you why, and you may ask us to review the decision.

You may ask us to close your account in [Settings](/app/settings). We may need to keep some records, as our [Privacy Policy](/legal/privacy) explains.`],
  ['Our responsibility', `As far as the law allows, the Municipality is not responsible for problems caused by events or services outside its reasonable control. This does not remove any responsibility that the law does not allow us to exclude.`],
  ['Complaints and governing law', `Please bring a concern to the responsible office first. You may also use any complaint process, court action or other remedy that the law gives you.

Philippine law applies to these terms. If one part cannot be enforced, the rest still applies.`, [{ label: 'Ease of Doing Business Act (RA 11032)', url: 'https://lawphil.net/statutes/repacts/ra2018/ra_11032_2018.html' }]],
  ['Changes and contact', `If we change these terms, we will post the new version and its date on this page.

For help, email support@better-getafe.raiseaticket.com or [send a support ticket](https://better-getafe.raiseaticket.com/support/#/newticket). Formal applications, appeals and legal notices must go through the official channel for that service.`],
])
