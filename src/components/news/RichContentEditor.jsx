import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { EditorContent, useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Image from '@tiptap/extension-image'
import Link from '@tiptap/extension-link'
import Underline from '@tiptap/extension-underline'
import Placeholder from '@tiptap/extension-placeholder'
import { Bold, Heading2, Heading3, ImagePlus, Italic, Link2, List, ListOrdered, LoaderCircle, Music2, Paperclip, Underline as UnderlineIcon, Video, FolderOpen } from 'lucide-react'
import { documentFileAccept, isDocumentFile } from '../../services/mediaUpload'
import { DestinationFigure, NewsAudio, NewsVideo } from './NewsMediaNodes'
import './RichContentEditor.css'

const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])
const AUDIO_TYPES = new Set(['audio/mpeg', 'audio/wav', 'audio/ogg'])
const VIDEO_TYPES = new Set(['video/mp4', 'video/webm'])
const TYPE_LIMITS = { image: 5, audio: 20, video: 100 }
const MEDIA_REFERENCE_PATTERN = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i

const NewsImage = Image.extend({
  addAttributes() {
    return { ...this.parent?.(), 'data-news-media': {
      default: null,
      parseHTML: element => element.getAttribute('data-news-media'),
      renderHTML: attributes => attributes['data-news-media'] ? { 'data-news-media': attributes['data-news-media'] } : {},
    } }
  },
}).configure({ inline: false, allowBase64: false })

function fileKind(file, allowDocuments) {
  if (IMAGE_TYPES.has(file.type)) return 'image'
  if (AUDIO_TYPES.has(file.type)) return 'audio'
  if (VIDEO_TYPES.has(file.type)) return 'video'
  if (allowDocuments && isDocumentFile(file)) return 'document'
  return ''
}

function mediaNode(item, kind) {
  const id = item?.id
  const src = item?.preview_url || item?.url || ''
  if (!MEDIA_REFERENCE_PATTERN.test(id || '') || !src) throw new Error('The uploaded media is missing its verified ID or preview URL.')
  if (kind === 'image') return { type: 'image', attrs: { src, alt: item.original_filename || '', 'data-news-media': id } }
  if (kind === 'audio') return { type: 'newsAudio', attrs: { src, controls: true, preload: 'metadata', 'data-news-media': id } }
  if (kind === 'video') return { type: 'newsVideo', attrs: { src, controls: true, preload: 'metadata', 'data-news-media': id } }
  const name = item.original_filename || 'Download attachment'
  return {
    type: 'paragraph',
    content: [{ type: 'text', text: name, marks: [{ type: 'link', attrs: { href: src, title: name, 'data-news-media': id } }] }],
  }
}

function renumberFigures(editor) {
  const updates = []
  let figureNumber = 0
  editor.state.doc.descendants((node, position) => {
    if (node.type.name !== 'destinationFigure') return
    figureNumber += 1
    if (Number(node.attrs.figureNumber) !== figureNumber) updates.push({ position, node, figureNumber })
  })
  if (!updates.length) return false
  const transaction = editor.state.tr
  updates.forEach(({ position, node, figureNumber: nextNumber }) => transaction.setNodeMarkup(position, undefined, { ...node.attrs, figureNumber: nextNumber }))
  editor.view.dispatch(transaction)
  return true
}

function ContentToolbar({ editor, disabled, uploadState, onChooseUpload, onBrowseLibrary, onLink, allowMedia, allowDocuments }) {
  const control = (label, Icon, active, action, extra = {}) => (
    <button type="button" className="cms-rich-editor-tool" aria-label={label} title={label}
      aria-pressed={active || false} disabled={!editor || disabled} onClick={action} {...extra}>
      <Icon size={17} aria-hidden="true" />
    </button>
  )
  return <div className="cms-rich-editor-toolbar" role="toolbar" aria-label="Article formatting">
    {control('Heading 2', Heading2, editor?.isActive('heading', { level: 2 }), () => editor.chain().focus().toggleHeading({ level: 2 }).run())}
    {control('Heading 3', Heading3, editor?.isActive('heading', { level: 3 }), () => editor.chain().focus().toggleHeading({ level: 3 }).run())}
    <span className="cms-rich-editor-divider" aria-hidden="true" />
    {control('Bold', Bold, editor?.isActive('bold'), () => editor.chain().focus().toggleBold().run())}
    {control('Italic', Italic, editor?.isActive('italic'), () => editor.chain().focus().toggleItalic().run())}
    {control('Underline', UnderlineIcon, editor?.isActive('underline'), () => editor.chain().focus().toggleUnderline().run())}
    {control('Bullet list', List, editor?.isActive('bulletList'), () => editor.chain().focus().toggleBulletList().run())}
    {control('Numbered list', ListOrdered, editor?.isActive('orderedList'), () => editor.chain().focus().toggleOrderedList().run())}
    {control('Add link', Link2, editor?.isActive('link'), onLink, { title: 'Link selected text to a website or portal page' })}
    {!allowMedia && onBrowseLibrary && control('Insert figure', ImagePlus, false, onBrowseLibrary, { title: 'Insert a numbered figure from the Media Library at the cursor' })}
    {allowMedia && <>
      <span className="cms-rich-editor-divider" aria-hidden="true" />
      {control('Upload image', ImagePlus, false, () => onChooseUpload('image'))}
      {control('Upload audio', Music2, false, () => onChooseUpload('audio'))}
      {control('Upload video', Video, false, () => onChooseUpload('video'))}
      {allowDocuments && <button type="button" className="cms-rich-editor-tool cms-rich-editor-library" disabled={!editor || disabled} onClick={() => onChooseUpload('document')}>
        <Paperclip size={16} aria-hidden="true" /><span>Upload document</span>
      </button>}
      <button type="button" className="cms-rich-editor-tool cms-rich-editor-library" disabled={!editor || disabled} onClick={onBrowseLibrary}>
        <FolderOpen size={16} aria-hidden="true" /><span>Media library</span>
      </button>
    </>}
    {uploadState && <span className="cms-rich-editor-uploading" role="status"><LoaderCircle size={15} className="cms-rich-editor-spinner" aria-hidden="true" />{uploadState}</span>}
  </div>
}

export default function RichContentEditor({ value = '', onChange, uploadFile, onUploadingChange, onBrowseLibrary, editorRef, disabled = false, allowMedia = true, allowDocuments = false, figureImages = false }) {
  const [error, setError] = useState('')
  const [uploadState, setUploadState] = useState('')
  const inputRefs = useRef({})
  const onChangeRef = useRef(onChange)
  const uploadFileRef = useRef(uploadFile)
  const onUploadingChangeRef = useRef(onUploadingChange)
  const uploadStateRef = useRef(false)
  onChangeRef.current = onChange
  uploadFileRef.current = uploadFile
  onUploadingChangeRef.current = onUploadingChange

  const acceptByKind = useMemo(() => ({
    image: 'image/jpeg,image/png,image/webp',
    audio: 'audio/mpeg,audio/wav,audio/ogg',
    video: 'video/mp4,video/webm',
    ...(allowDocuments ? { document: documentFileAccept } : {}),
  }), [allowDocuments])

  const setBusy = useCallback((busy, status = '') => {
    uploadStateRef.current = busy
    setUploadState(status)
    onUploadingChangeRef.current?.(busy)
  }, [])

  const uploadFiles = useCallback(async (editor, files, position = null, expectedKind = '') => {
    const validFiles = []
    for (const file of [...files]) {
      const kind = fileKind(file, allowDocuments)
      if (!kind || (expectedKind && kind !== expectedKind)) {
        setError(`${file.name}: choose a supported ${expectedKind || 'file'} format.`)
        continue
      }
      if (TYPE_LIMITS[kind] && file.size > TYPE_LIMITS[kind] * 1024 * 1024) {
        setError(`${file.name}: ${kind} files must be ${TYPE_LIMITS[kind]} MB or smaller.`)
        continue
      }
      validFiles.push({ file, kind })
    }
    if (!validFiles.length) return
    if (!uploadFileRef.current) {
      setError('Media uploads are unavailable. Try again later.')
      return
    }
    setError('')
    setBusy(true, `Uploading ${validFiles.length === 1 ? 'media' : `${validFiles.length} files`}…`)
    let insertAt = position ?? editor.state.selection.from
    try {
      for (const { file, kind } of validFiles) {
        const item = await uploadFileRef.current(file, kind)
        if (editor.isDestroyed) return
        const node = mediaNode(item, kind)
        const at = Math.max(0, Math.min(insertAt, editor.state.doc.content.size))
        // Block media needs a following text block so ProseMirror can keep its
        // text cursor inside inline content instead of at the document edge.
        editor.chain().focus().insertContentAt(at, [node, { type: 'paragraph' }]).run()
        insertAt = editor.state.selection.from
      }
    } catch (failure) {
      setError(failure?.message || 'The media upload failed. Try again.')
    } finally {
      setBusy(false)
    }
  }, [allowDocuments, setBusy])

  const extensions = useMemo(() => [
    StarterKit.configure({ heading: { levels: [2, 3] }, link: false, underline: false }),
    NewsImage,
    ...(figureImages ? [DestinationFigure] : []),
    NewsAudio,
    NewsVideo,
    Link.extend({
      addAttributes() {
        return {
          ...this.parent?.(),
          title: { default: null, parseHTML: element => element.getAttribute('title'), renderHTML: attrs => attrs.title ? { title: attrs.title } : {} },
          'data-news-media': {
            default: null,
            parseHTML: element => element.getAttribute('data-news-media'),
            renderHTML: attrs => attrs['data-news-media'] ? { 'data-news-media': attrs['data-news-media'] } : {},
          },
          'data-link-preview': {
            default: null,
            parseHTML: element => element.getAttribute('data-link-preview'),
            renderHTML: attrs => attrs['data-link-preview'] ? { 'data-link-preview': attrs['data-link-preview'] } : {},
          },
        }
      },
    }).configure({ openOnClick: false, autolink: true, HTMLAttributes: { rel: 'noopener noreferrer', target: '_blank' } }),
    Underline,
    Placeholder.configure({ placeholder: 'Write the full article content…' }),
  ], [uploadFiles, figureImages])

  const editor = useEditor({
    extensions,
    content: value || '<p></p>',
    editable: !disabled,
    immediatelyRender: false,
    editorProps: {
      attributes: { class: 'cms-rich-editor-content', role: 'textbox', 'aria-label': 'Full content', 'aria-multiline': 'true' },
      handleDrop: (view, event) => {
        const files = [...(event.dataTransfer?.files || [])]
        if (!files.length) return false
        event.preventDefault()
        event.stopPropagation()
        const position = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos ?? view.state.selection.from
        void uploadFiles(editor, files, position)
        return true
      },
      handlePaste: (view, event) => {
        const files = [...(event.clipboardData?.files || [])]
        if (!files.length) return false
        event.preventDefault()
        void uploadFiles(editor, files, view.state.selection.from)
        return true
      },
    },
    onUpdate: ({ editor: current }) => {
      if (figureImages && renumberFigures(current)) return
      onChangeRef.current?.(current.getHTML())
    },
  })

  useEffect(() => {
    if (editor && editor.getHTML() !== (value || '<p></p>')) editor.commands.setContent(value || '<p></p>', { emitUpdate: false })
  }, [editor, value])

  useEffect(() => {
    if (editorRef) editorRef.current = editor
    return () => { if (editorRef?.current === editor) editorRef.current = null }
  }, [editor, editorRef])

  useEffect(() => {
    editor?.setEditable(!disabled)
  }, [disabled, editor])

  useEffect(() => () => {
    if (uploadStateRef.current) onUploadingChangeRef.current?.(false)
  }, [])

  const chooseUpload = kind => inputRefs.current[kind]?.click()

  const addLink = () => {
    if (!editor) return
    const current = editor.getAttributes('link').href || 'https://'
    const currentPreview = editor.getAttributes('link')['data-link-preview'] || ''
    const raw = window.prompt('Enter a web address or internal portal path for the selected text (for example, /barangays/pandanon).', current)
    if (raw === null) return
    const href = raw.trim()
    if (!href) return editor.chain().focus().extendMarkRange('link').unsetLink().run()
    const preview = window.prompt('Optional short description to show in the link hover preview.', currentPreview)
    const setLink = () => editor.chain().focus().extendMarkRange('link').setLink({ href, 'data-link-preview': preview?.trim().slice(0, 240) || null }).run()
    const internalPath = href.startsWith('/') && !href.startsWith('//') && !/[\\\u0000-\u001f]/.test(href)
    try {
      if (internalPath) {
        setError('')
        setLink()
        return
      }
      const parsed = new URL(href)
      if (!['http:', 'https:', 'mailto:'].includes(parsed.protocol)) throw new Error('unsupported')
    } catch {
      setError('Enter a valid https://, http://, or mailto: link.')
      return
    }
    setError('')
    setLink()
  }

  return <div className={`cms-rich-editor${disabled ? ' is-disabled' : ''}`}>
    <ContentToolbar editor={editor} disabled={disabled || uploadState !== ''} uploadState={uploadState} allowMedia={allowMedia} allowDocuments={allowDocuments}
      onChooseUpload={chooseUpload} onBrowseLibrary={onBrowseLibrary} onLink={addLink} />
    {allowMedia && Object.entries(acceptByKind).map(([kind, accept]) => <input key={kind} ref={element => { inputRefs.current[kind] = element }} className="cms-rich-editor-file-input"
      type="file" accept={accept} multiple aria-label={`Choose ${kind} files`} disabled={disabled || Boolean(uploadState)}
      onChange={event => { const files = [...event.currentTarget.files]; event.currentTarget.value = ''; if (files.length && editor) void uploadFiles(editor, files, null, kind) }} />)}
    <div className="cms-rich-editor-frame" aria-busy={Boolean(uploadState)}><EditorContent editor={editor} /></div>
    {error && <p className="cms-rich-editor-error" role="alert">{error}</p>}
    {!error && <p className="cms-rich-editor-help">{allowMedia ? 'Images up to 5 MB, audio up to 20 MB, and video up to 100 MB.' : 'Select text, choose Add link, and enter a portal path such as /barangays/pandanon or /discover/pandanon-island. Add an optional short description to show on hover.'}{figureImages ? ' Place the cursor in the description and choose Insert figure to add a numbered image at that point.' : ''}</p>}
  </div>
}
