import { Node, mergeAttributes } from '@tiptap/core'

const mediaReference = {
  'data-news-media': {
    default: null,
    parseHTML: element => element.getAttribute('data-news-media'),
    renderHTML: attributes => attributes['data-news-media']
      ? { 'data-news-media': attributes['data-news-media'] }
      : {},
  },
}

const sourceAttribute = {
  src: {
    default: null,
    parseHTML: element => element.getAttribute('src'),
    renderHTML: attributes => attributes.src ? { src: attributes.src } : {},
  },
}

const controlAttributes = {
  controls: {
    default: true,
    parseHTML: element => element.hasAttribute('controls'),
    renderHTML: attributes => attributes.controls ? { controls: '' } : {},
  },
  preload: {
    default: 'metadata',
    parseHTML: element => element.getAttribute('preload') || 'metadata',
    renderHTML: attributes => ({ preload: attributes.preload || 'metadata' }),
  },
}

export const NewsImage = Node.create({
  name: 'image',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return { ...this.parent?.(), ...mediaReference }
  },
  parseHTML() {
    return [{ tag: 'img[src]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['img', mergeAttributes(HTMLAttributes)]
  },
})

export const DestinationFigure = Node.create({
  name: 'destinationFigure',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      src: { default: null, parseHTML: element => element.querySelector('img')?.getAttribute('src'), renderHTML: () => ({}) },
      alt: { default: '', parseHTML: element => element.querySelector('img')?.getAttribute('alt') || '', renderHTML: () => ({}) },
      'data-news-media': { default: null, parseHTML: element => element.getAttribute('data-news-media') || element.querySelector('img')?.getAttribute('data-news-media'), renderHTML: () => ({}) },
      figureNumber: { default: 1, parseHTML: element => Number(element.getAttribute('data-figure-number')) || 1, renderHTML: () => ({}) },
      caption: { default: '', parseHTML: element => element.querySelector('figcaption')?.textContent?.replace(/^Fig\.\s*\d+\.?\s*/i, '').trim() || '', renderHTML: () => ({}) },
    }
  },
  parseHTML() { return [{ tag: 'figure[data-destination-figure]' }] },
  renderHTML({ node }) {
    const { src, alt, caption, figureNumber } = node.attrs
    return ['figure', { 'data-destination-figure': 'true', 'data-news-media': node.attrs['data-news-media'], 'data-figure-number': figureNumber },
      ['img', { src, alt: alt || '', 'data-news-media': node.attrs['data-news-media'] }],
      ['figcaption', {}, `Fig. ${figureNumber}. ${caption || ''}`]]
  },
})

export const NewsAudio = Node.create({
  name: 'newsAudio',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return { ...sourceAttribute, ...controlAttributes, ...mediaReference }
  },
  parseHTML() {
    return [{ tag: 'audio[src]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['audio', mergeAttributes(HTMLAttributes)]
  },
})

export const NewsVideo = Node.create({
  name: 'newsVideo',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return { ...sourceAttribute, ...controlAttributes, ...mediaReference }
  },
  parseHTML() {
    return [{ tag: 'video[src]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['video', mergeAttributes(HTMLAttributes)]
  },
})
