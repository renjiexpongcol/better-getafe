import test from 'node:test'
import assert from 'node:assert/strict'
import { sanitizeRichText, renderNewsMedia } from '../server/src/services/sanitizeHtml.js'

test('sanitized and rendered article audio hides the native download action', () => {
  const sanitized = sanitizeRichText('<audio src="/media/song.mp3" controls></audio>')
  assert.match(sanitized, /controlslist="nodownload"/i)

  const rendered = renderNewsMedia('<audio data-news-media="3b5c16d0-0b00-4000-8000-123456789abc" controls></audio>', new Map([
    ['3b5c16d0-0b00-4000-8000-123456789abc', '/api/news/story?attachment=3b5c16d0-0b00-4000-8000-123456789abc'],
  ]))
  assert.match(rendered, /controlslist="nodownload"/i)
  assert.match(rendered, /\/api\/news\/story\?attachment=/)
})
