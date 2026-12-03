import test from 'node:test'
import assert from 'node:assert/strict'
import { sanitizeRichText, renderNewsMedia } from '../server/src/services/sanitizeHtml.js'
import { isHtmlDocumentNavigation, renderAudioAttachmentPage } from '../server/src/services/audioAttachmentPage.js'

test('sanitized and rendered article audio hides the native download action', () => {
  assert.equal(isHtmlDocumentNavigation('GET', 'text/html,application/xhtml+xml', 'document'), true)
  assert.equal(isHtmlDocumentNavigation('GET', 'audio/webm,*/*', 'audio'), false)
  assert.equal(isHtmlDocumentNavigation('HEAD', 'text/html', 'document'), false)
  const sanitized = sanitizeRichText('<audio src="/media/song.mp3" controls></audio>')
  assert.match(sanitized, /controlslist="nodownload"/i)

  const rendered = renderNewsMedia('<audio data-news-media="3b5c16d0-0b00-4000-8000-123456789abc" controls></audio>', new Map([
    ['3b5c16d0-0b00-4000-8000-123456789abc', '/api/news/story?attachment=3b5c16d0-0b00-4000-8000-123456789abc'],
  ]))
  assert.match(rendered, /controlslist="nodownload"/i)
  assert.match(rendered, /\/api\/news\/story\?attachment=/)

  const standalone = renderAudioAttachmentPage('Civic update', '/api/news/story?attachment=3b5c16d0-0b00-4000-8000-123456789abc')
  assert.match(standalone, /controlslist="nodownload"/i)
  assert.match(standalone, /<audio controls/)
  assert.match(standalone, /\/api\/news\/story\?attachment=/)
  assert.doesNotMatch(standalone, />Download</i)
  assert.match(renderAudioAttachmentPage('<script>alert(1)</script>', '/audio.mp3'), /&lt;script&gt;/)
})
