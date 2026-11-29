// Official Getafe barangay names and PSGC codes from the PSA Q3 2026 release.
// Keep names available even before the municipality adds local profile details.
const entries = [
  ['Alumar', '0701226001'],
  ['Banacon', '0701226002'],
  ['Buyog', '0701226003'],
  ['Cabasakan', '0701226004'],
  ['Campao Occidental', '0701226006'],
  ['Campao Oriental', '0701226007'],
  ['Cangmundo', '0701226008'],
  ['Carlos P. Garcia', '0701226009'],
  ['Corte Baud', '0701226010'],
  ['Handumon', '0701226011'],
  ['Jagoliao', '0701226012'],
  ['Jandayan Norte', '0701226013'],
  ['Jandayan Sur', '0701226014'],
  ['Mahanay', '0701226015'],
  ['Nasingin', '0701226016'],
  ['Pandanon', '0701226017'],
  ['Poblacion', '0701226018'],
  ['Saguise', '0701226019'],
  ['Salog', '0701226020'],
  ['San Jose', '0701226021'],
  ['Santo Niño', '0701226022'],
  ['Taytay', '0701226023'],
  ['Tugas', '0701226024'],
  ['Tulang', '0701226025'],
]

const toId = value => value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

export const GETAFE_BARANGAY_DIRECTORY = Object.freeze(entries.map(([name, psgcCode]) => Object.freeze({
  id: toId(name),
  slug: toId(name),
  name,
  psgcCode,
  description: '',
  more_information: '',
  cover_image: '',
  cover_image_alt: '',
  captain: '',
  population: null,
  coords: null,
  lastUpdated: '',
  researchData: Object.freeze({
    psgcData: Object.freeze({
      psgcCode,
      sourceVersion: 'Q3_2026',
      sourceUrl: 'https://psa.gov.ph/classification/psgc/barangays/0701226000',
    }),
  }),
})))
