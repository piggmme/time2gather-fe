import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'

const root = process.argv[2] || 'dist/client'
const read = path => readFileSync(root + path, 'utf8')
const locales = readdirSync('src/i18n/locales').filter(file => file.endsWith('.json')).map(file => file.slice(0, -5))
const urls = [...read('/sitemap-0.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => new URL(match[1]))
const html = path => read(path + 'index.html')
const graph = page => JSON.parse(page.match(/<script type="application\/ld\+json">(.+?)<\/script>/s)[1])['@graph']

test('sitemap only lists localized, self-canonical public pages', () => {
  for (const url of urls) {
    assert(locales.includes(url.pathname.split('/')[1]), url.href)
    const page = html(url.pathname)
    assert(page.includes('rel="canonical" href="' + url.href + '"'), url.href)
    assert(!page.includes('content="noindex'), url.href)
  }
  for (const locale of locales) {
    for (const suffix of ['', 'about/', 'contact/', 'terms/', 'privacy/', 'blog/']) {
      assert(urls.some(url => url.pathname === '/' + locale + '/' + suffix))
    }
  }
})

test('localized application and linked FAQ answers match rendered content', () => {
  for (const locale of locales) {
    const page = html('/' + locale + '/')
    const nodes = graph(page)
    const app = nodes.find(node => node['@type'] === 'WebApplication')
    assert.equal(new URL(app.url).pathname, '/' + locale + '/')
    const rendered = page.replaceAll('&#39;', '\'').replaceAll('&quot;', '"').replaceAll('&amp;', '&')
    assert(app.featureList.every(feature => rendered.includes('>' + feature + '<')), locale)
    const questions = nodes.find(node => node['@type'] === 'FAQPage').mainEntity
    assert.equal(new Set(questions.map(q => q.url)).size, 8)
    for (const question of questions) {
      assert(question.url.startsWith(app.url + '#faq-'))
      assert(page.includes('<details id="' + new URL(question.url).hash.slice(1) + '"'))
    }
  }
})

test('published posts connect to their localized blog and canonical page', () => {
  const posts = urls.filter(url => /^\/[^/]+\/blog\/[^/]+\/$/.test(url.pathname))
  assert(posts.length >= locales.length)
  for (const url of posts) {
    const nodes = graph(html(url.pathname))
    const article = nodes.find(node => node['@type'] === 'BlogPosting')
    const trail = nodes.find(node => node['@type'] === 'BreadcrumbList')
    assert(trail, url.href)
    assert.equal(trail.itemListElement[1].item, new URL('../', url).href)
    assert.equal(trail.itemListElement[2].name, article.headline)
    assert.equal(nodes.find(node => node['@id'] === url.href + '#page').mainEntity['@id'], article['@id'])
  }
})

test('Google Calendar disclosures are localized on the homepage and privacy page', () => {
  const notices = new Set()
  for (const locale of locales) {
    const privacy = html('/' + locale + '/privacy/')
    assert(privacy.includes('id="google-calendar"'), locale)
    for (const id of ['google-sharing', 'google-protection']) {
      assert(privacy.includes(`id="${id}"`), locale + ' ' + id)
    }
    assert(privacy.includes('2026-12-24'), locale)
    const answer = graph(html('/' + locale + '/')).find(node => node['@type'] === 'FAQPage').mainEntity.find(q => q.url.endsWith('#faq-calendar')).acceptedAnswer.text
    assert(answer.includes('Google Calendar'), locale)
    notices.add(answer)
  }
  assert.equal(notices.size, locales.length)
})
