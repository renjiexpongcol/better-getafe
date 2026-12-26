// Built-in questions for the public Help page (/help).
// Each answer describes how the portal behaves today, so update it when the
// matching limit, message or screen changes. Staff add further questions from
// Admin > Public content, using the "help" record.
export const HELP_GROUPS = [
  {
    id: 'assistant',
    title: 'Getafe AI Assistant',
    items: [
      {
        id: 'assistant-cannot-connect',
        question: 'Why does the assistant say “I can’t connect right now. Please try again or contact the Municipality.”?',
        answer: ['The assistant could not finish your answer. This can happen when your internet connection drops or when the assistant service is temporarily unavailable.'],
        steps: ['Check that you are connected to the internet.', 'Wait a moment, then send your question again.', 'If it keeps happening, reload the page.', 'If you need an answer now, contact the Municipality.'],
        links: [['Contact the Municipality', '/contact'], ['Browse municipal services', '/services']],
      },
      {
        id: 'assistant-chat-limit',
        question: 'Why does it say “You have reached the chat limit. Please wait before sending another question.”?',
        answer: [
          'The assistant accepts up to 6 questions a minute and 30 questions an hour. This keeps it available for everyone.',
          'If you sent several questions quickly, wait about a minute and try again. If you reached the hourly limit, you may need to wait up to an hour. People who share the same internet connection, such as an office or a computer shop, may share the same limit.',
        ],
        links: [['Browse municipal services', '/services'], ['Search the website', '/search']],
      },
      {
        id: 'assistant-no-answer',
        question: 'Why does the assistant say it can’t verify the steps or requirements?',
        answer: ['The assistant looks at the information published on this website first, and may then search public websites. When it can’t find enough to support an answer, it tells you instead of guessing. Try naming the exact service or document, or ask the office that handles it.'],
        links: [['Departments and offices', '/departments'], ['Contact the Municipality', '/contact']],
      },
      {
        id: 'assistant-accuracy',
        question: 'Can I rely on the assistant’s answers?',
        answer: ['Use them as a guide. AI answers can be incomplete, so open the sources shown with the answer. If an answer says it comes from public websites, it is not from the Municipality’s own records. Always confirm important details, such as requirements and fees, with the office before you visit or pay.'],
      },
      {
        id: 'assistant-privacy',
        question: 'What should I not type in the chat?',
        answer: ['Do not enter personal or sensitive information, such as passwords, verification codes, ID numbers or bank details. The assistant does not need them to answer your question.'],
        links: [['Privacy Policy', '/legal/privacy']],
      },
      {
        id: 'assistant-languages',
        question: 'Which languages does the assistant understand?',
        answer: ['The assistant can answer in English, Filipino and Cebuano. Choose from the languages listed at the top of the assistant window.'],
      },
    ],
  },
  {
    id: 'account',
    title: 'Account and sign-in',
    items: [
      {
        id: 'account-create',
        question: 'Do I need an account to use this website?',
        answer: ['No. Anyone can read news, services, hotlines and other public pages. You need a resident account to apply for a service online and follow your requests.'],
        links: [['Sign in or create an account', '/auth/login']],
      },
      {
        id: 'account-forgot-password',
        question: 'I forgot my password. What should I do?',
        steps: ['Open the Reset Password page and enter your email address.', 'Enter the verification code sent to your email.', 'Choose a new password that meets all the requirements shown.'],
        links: [['Reset your password', '/auth/forgot-password']],
      },
      {
        id: 'account-no-code',
        question: 'I did not receive my verification code. What can I do?',
        answer: ['Check your spam or junk folder and make sure the email address is correct. You can ask for another code after a short wait. A sign-in code works for 10 minutes, so always use the newest one.'],
      },
      {
        id: 'account-too-many-attempts',
        question: 'Why does it say “Too many attempts”?',
        answer: ['Sign-in is paused for a while after several failed tries to protect your account. Wait before you try again. If you are not sure of your password, reset it.'],
        links: [['Reset your password', '/auth/forgot-password']],
      },
      {
        id: 'account-google',
        question: 'Why can’t I sign in with Google?',
        answer: ['Try again and choose a Google account with a verified email address. If the attempt expired or was cancelled, start again from the sign-in page. Some accounts can’t use Google sign-in and need the portal password.'],
        links: [['Go to sign in', '/auth/login'], ['Ask for help', '/contact']],
      },
    ],
  },
  {
    id: 'services',
    title: 'Services and requests',
    items: [
      {
        id: 'services-requirements',
        question: 'Where can I find the requirements and fees for a service?',
        answer: ['Open Municipal Services and choose the service. Its page shows the published requirements, fees and responsible office. If a detail is missing, confirm it with the office before you visit.'],
        links: [['Municipal services', '/services'], ['Departments and offices', '/departments']],
      },
      {
        id: 'services-apply',
        question: 'How do I apply for a service online?',
        steps: ['Open Municipal Services and choose the service.', 'Start the application. You will be asked to sign in if you have not yet done so.', 'Fill in the form, add the required documents and submit it.'],
        note: 'Not every service accepts online applications. If yours does not, its page will say so.',
        links: [['Municipal services', '/services']],
      },
      {
        id: 'services-track',
        question: 'How do I check the status of my request?',
        answer: ['Sign in and open Your Service Requests. “Additional Information Required” means the office needs something from you. “Payment Required” means a payment is due. “Ready for Release” means your document or result is ready.'],
        links: [['Your service requests', '/app/e-requests']],
      },
      {
        id: 'services-files',
        question: 'What files can I upload with an application?',
        answer: ['You can upload PDF, PNG or JPEG files of up to 4 MB each. If a file is too large, scan it at a lower quality or save it as a smaller PDF.'],
      },
      {
        id: 'services-barangay-clearance',
        question: 'How do I get a barangay clearance?',
        answer: ['Your own barangay issues it. Read the guide, then contact your barangay to confirm its requirements and hours.'],
        links: [['Barangay clearance guide', '/services/barangay-clearance'], ['Find your barangay', '/barangays']],
      },
    ],
  },
  {
    id: 'website',
    title: 'Using this website',
    items: [
      {
        id: 'website-page-not-loading',
        question: 'A page is not loading or shows an error. What can I do?',
        steps: ['Check your internet connection.', 'Reload the page.', 'Try another browser or device.', 'If it still does not work, send a support ticket with the page address and what you saw.'],
        links: [['Send a support ticket', '/contact#contact-message']],
      },
      {
        id: 'website-accessibility',
        question: 'Can I make the text larger or easier to read?',
        answer: ['Yes. Open Accessibility Tools, the floating button at the edge of the page. You can change the text size and contrast, underline links and use a more readable font.'],
        links: [['Accessibility Statement', '/accessibility']],
      },
      {
        id: 'website-newsletter',
        question: 'How do I get municipal news by email?',
        answer: ['Enter your email address in the newsletter form at the bottom of any public page, then open the confirmation link sent to your inbox.'],
        links: [['News and updates', '/news']],
      },
    ],
  },
  {
    id: 'contact',
    title: 'Contact and emergencies',
    items: [
      {
        id: 'contact-municipality',
        question: 'How do I contact the Municipality?',
        answer: ['The Contact page has the support ticket form, the email address and the office address. Phone numbers and office hours appear there once they are posted.'],
        links: [['Contact us', '/contact']],
      },
      {
        id: 'contact-report-concern',
        question: 'How do I report a problem in my community?',
        answer: ['Sign in and open Help & Support to report a concern. Add the barangay, the location and a photo if you have one. If it is urgent or someone is in danger, call for help first.'],
        links: [['Report a concern', '/app/help?report=1'], ['Emergency hotlines', '/emergency-hotlines']],
      },
      {
        id: 'contact-emergency',
        question: 'Who do I call in an emergency?',
        answer: ['Call 911. Do not wait for a reply from the assistant or a support ticket. Local police, fire, medical and rescue numbers are on the Emergency Hotlines page.'],
        links: [['Emergency hotlines', '/emergency-hotlines']],
      },
    ],
  },
]
