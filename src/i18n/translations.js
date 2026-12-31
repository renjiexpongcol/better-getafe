const english = {
  nav: {
    overview: 'Overview', services: 'Services', records: 'Records', support: 'Support',
    dashboard: 'Dashboard', browseServices: 'Browse Services', applications: 'My Applications',
    appointments: 'Appointments', documents: 'My Documents', payments: 'Payments', help: 'Help & Support',
  },
  account: { myAccount: 'My Account', requests: 'My Requests', settings: 'Settings', signOut: 'Sign out', signingOut: 'Signing out…',
    manage: 'Manage account', compactLists: 'Compact lists', on: 'On', off: 'Off', shortcuts: 'Keyboard shortcuts', shortcutsHelp: 'Use these keys anywhere in the portal.',
    searchKey: 'Go to search', shortcutsKey: 'Open this list', arrowKeys: 'Move through the account menu', escapeKey: 'Close a menu or window' },
  settings: {
    title: 'Account settings', description: 'Manage your resident account preferences.', categories: 'Settings categories',
    account: 'Account', accountDescription: 'Profile and personal info', security: 'Security', securityDescription: 'Password and access',
    notifications: 'Notifications', notificationsDescription: 'Alerts and preferences', privacy: 'Privacy & Data', privacyDescription: 'Manage your data',
    appearance: 'Appearance', appearanceDescription: 'Theme and display', languageRegion: 'Language & Region', languageRegionDescription: 'Language and time zone',
    accountSettings: 'Account Settings', securitySettings: 'Security Settings', notificationSettings: 'Notifications Settings',
    privacySettings: 'Privacy & Data Settings', appearanceSettings: 'Appearance Settings', languageRegionSettings: 'Language & Region Settings',
    manageAccount: 'Manage your account preferences and options.', manageSecurity: 'Manage your security preferences and options.',
    managePrivacy: 'Manage your privacy preferences and options.', notificationsIntro: 'Manage how you receive updates from the Municipality of Getafe.', appearanceIntro: 'Choose how the portal looks and feels for you.',
    languageIntro: 'Choose the language and regional formats used across your resident portal.', cancel: 'Cancel', save: 'Save Changes', saving: 'Saving…', reset: 'Reset defaults',
    livePreview: 'Changes preview immediately. Select Save Changes to keep them on your account.',
    theme: 'Theme', themeDescription: 'Choose light, dark, or follow your device.', light: 'Light', dark: 'Dark', system: 'System',
    contrast: 'Contrast', contrastDescription: 'Improve visual contrast throughout the portal.', standard: 'Standard', high: 'High',
    textSize: 'Text size', textSizeDescription: 'Adjust the size of portal text.', small: 'Small', default: 'Default', large: 'Large',
    reduceMotion: 'Reduce motion', reduceMotionDescription: 'Use fewer animations and transitions.',
    language: 'Language', languageDescription: 'Translate portal interface labels and help text.', english: 'English', cebuano: 'Bisaya / Cebuano',
    region: 'Region', regionDescription: 'Used for regional number and date conventions.', philippines: 'Philippines',
    timezone: 'Time zone', timezoneDescription: 'Resident portal time zone.', dateFormat: 'Date format', dateFormatDescription: 'Choose how dates are displayed.',
    timeFormat: 'Time format', timeFormatDescription: 'Choose how times are displayed.', twelveHour: '12-hour', twentyFourHour: '24-hour',
    weekStart: 'First day of week', weekStartDescription: 'Choose the first day shown in calendars.', sunday: 'Sunday', monday: 'Monday',
  },
}

const cebuano = {
  nav: {
    overview: 'Kinatibuk-ang Paglantaw', services: 'Mga Serbisyo', records: 'Mga Rekord', support: 'Tabang',
    dashboard: 'Dashboard', browseServices: 'Tan-awa ang mga Serbisyo', applications: 'Akong mga Aplikasyon',
    appointments: 'Mga Appointment', documents: 'Akong mga Dokumento', payments: 'Mga Bayranan', help: 'Tabang ug Suporta',
  },
  account: { myAccount: 'Akong Account', requests: 'Akong mga Hangyo', settings: 'Mga Setting', signOut: 'Paggawas', signingOut: 'Naggawas…',
    manage: 'Pamahalaa ang account', compactLists: 'Hugot nga mga lista', on: 'On', off: 'Off', shortcuts: 'Mga keyboard shortcut', shortcutsHelp: 'Magamit kini nga mga key bisan asa sa portal.',
    searchKey: 'Adto sa pagpangita', shortcutsKey: 'Ablihi kini nga lista', arrowKeys: 'Lihok sa account menu', escapeKey: 'Isira ang menu o window' },
  settings: {
    title: 'Mga Setting sa Account', description: 'Pamahalaa ang mga gusto sa imong resident account.', categories: 'Mga kategorya sa setting',
    account: 'Account', accountDescription: 'Profile ug personal nga impormasyon', security: 'Seguridad', securityDescription: 'Password ug access',
    notifications: 'Mga Notipikasyon', notificationsDescription: 'Mga pahibalo ug gusto', privacy: 'Pribasiya ug Data', privacyDescription: 'Pamahalaa ang imong data',
    appearance: 'Hitsura', appearanceDescription: 'Tema ug display', languageRegion: 'Pinulongan ug Rehiyon', languageRegionDescription: 'Pinulongan ug time zone',
    accountSettings: 'Mga Setting sa Account', securitySettings: 'Mga Setting sa Seguridad', notificationSettings: 'Mga Setting sa Notipikasyon',
    privacySettings: 'Mga Setting sa Pribasiya ug Data', appearanceSettings: 'Mga Setting sa Hitsura', languageRegionSettings: 'Mga Setting sa Pinulongan ug Rehiyon',
    manageAccount: 'Pamahalaa ang mga gusto ug opsyon sa imong account.', manageSecurity: 'Pamahalaa ang mga gusto ug opsyon sa seguridad.',
    managePrivacy: 'Pamahalaa ang mga gusto ug opsyon sa pribasiya.', notificationsIntro: 'Pilia kung unsaon nimo pagdawat sa mga pahibalo gikan sa Munisipyo sa Getafe.', appearanceIntro: 'Pilia kung unsaon pagpakita ug pagbati sa portal.',
    languageIntro: 'Pilia ang pinulongan ug mga pormat sa rehiyon sa imong resident portal.', cancel: 'Kanselahon', save: 'I-save ang mga Kausaban', saving: 'Nag-save…', reset: 'Ibalik sa default',
    livePreview: 'Ang mga kausaban makita dayon. Pilia ang I-save ang mga Kausaban aron tipigan kini sa imong account.',
    theme: 'Tema', themeDescription: 'Pilia ang hayag, ngitngit, o sundon ang imong device.', light: 'Hayag', dark: 'Ngitngit', system: 'Sistema',
    contrast: 'Contrast', contrastDescription: 'Palig-ona ang contrast sa tibuok portal.', standard: 'Standard', high: 'Taas',
    textSize: 'Gidak-on sa teksto', textSizeDescription: 'Usba ang gidak-on sa teksto sa portal.', small: 'Gamay', default: 'Default', large: 'Dako',
    reduceMotion: 'Pakunhora ang lihok', reduceMotionDescription: 'Gamita ang mas gamay nga animation ug transition.',
    language: 'Pinulongan', languageDescription: 'Hubara ang mga label ug tabang sa portal.', english: 'English', cebuano: 'Bisaya / Cebuano',
    region: 'Rehiyon', regionDescription: 'Gamita alang sa pormat sa numero ug petsa.', philippines: 'Pilipinas',
    timezone: 'Time zone', timezoneDescription: 'Time zone sa resident portal.', dateFormat: 'Pormat sa petsa', dateFormatDescription: 'Pilia kung unsaon pagpakita sa mga petsa.',
    timeFormat: 'Pormat sa oras', timeFormatDescription: 'Pilia kung unsaon pagpakita sa mga oras.', twelveHour: '12-oras', twentyFourHour: '24-oras',
    weekStart: 'Unang adlaw sa semana', weekStartDescription: 'Pilia ang unang adlaw sa kalendaryo.', sunday: 'Dominggo', monday: 'Lunes',
  },
}

export const translations = { en: english, ceb: cebuano }

export function translate(language, key, fallback = key) {
  const value = key.split('.').reduce((current, part) => current?.[part], translations[language] || translations.en)
  return value || key.split('.').reduce((current, part) => current?.[part], translations.en) || fallback
}
