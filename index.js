const express = require('express')
const dotenv = require('dotenv').config()
const fs = require('fs')
const path = require('path')
const findInFiles = require('find-in-files')
const createDOMPurify = require('dompurify')
const { JSDOM } = require('jsdom')
const window = new JSDOM('').window
const DOMPurify = createDOMPurify(window)
const { parse } = require('csv-parse')
const md = require('markdown-it')({typographer: true})
  .use(require('markdown-it-anchor'))
  .use(require('markdown-it-table-of-contents'), { 'includeLevel': [1,2,3] })
  .use(require('markdown-it-title'))
  .use(require('markdown-it-footnote'))
  .use(require('markdown-it-checkbox'))
  .use(require('markdown-it-underline'))
  .use(require('markdown-it-prism'))
  .use(require('@jamestomasino/markdown-it-vimwikitags'))

const rootURL = 'https://wiki.tomasino.org'
const rootFolder = '/var/www/wiki-web/'
const trackFolder = '/var/www/track/'
const sourceFileExt = '.md'
const app = express()
const port = 3000

// Engine for simple variable replacement in views
app.engine('wiki', function (filePath, options, callback) {
  fs.readFile(filePath, function (err, content) {
    let s
    if (err) return callback(err)
    let rendered = content.toString()
    for (s in options) {
      if (typeof options[s] === 'string') {
        rendered = rendered.replace('##' + s + '##', options[s])
      }
    }
    return callback(null, rendered)
  })
})

// Set up paths to views
app.set('views', './views')
app.set('view engine', 'wiki')

// Homepage
app.get('/', function (_req, res) {
  const fullUrl = rootURL + '/'
  try {
    const file = path.join(rootFolder, 'index' + sourceFileExt)
    const buffer = fs.readFileSync(file, { encoding: 'utf8' })
    const dirty = md.render(buffer)
    const content = DOMPurify.sanitize(dirty, { USE_PROFILES: { html: true } })
    res.render('index', { title: 'Tomasino Wiki', content: content, canonical: fullUrl})
  } catch (_e) {
    const content = '<p>There was a problem loading the website. Please try again later.</p>'
    res.status(404)
    res.render('basic', { title: 'Error: Problem loading site', content: content, canonical: fullUrl})
  }
})

app.get('/work/*', (req, res) => {
  const reject = () => {
    res.setHeader('www-authenticate', 'Basic')
    res.sendStatus(401)
  }

  const authorization = req.headers.authorization

  if (!authorization) {
    return reject()
  }

  const [username, password] = Buffer.from(
    authorization.replace('Basic ', ''),
    'base64'
  )
    .toString()
    .split(':')

  if (!(username === process.env.WORK_USER && password === process.env.WORK_SECRET)) {
    return reject()
  }

  const fullUrl = rootURL + req.originalUrl
  try {
    const file = path.join(rootFolder, decodeURIComponent(req.path)) + sourceFileExt
    const buffer = fs.readFileSync(file, { encoding: 'utf8' })
    renderFile(buffer, fullUrl, res)
  } catch (_e) {
    try {
      const file = path.join(rootFolder, decodeURIComponent(req.path), 'index') + sourceFileExt
      const buffer = fs.readFileSync(file, { encoding: 'utf8' })
      renderFile(buffer, fullUrl, res)
    } catch (_e) {
      fs.stat(path.join(rootFolder, decodeURIComponent(req.path)).replace(/\/$/, '') + sourceFileExt, (error) => {
        if (error) {
          const error = '<p>Entry not found. Please try again.</p>'
          const content = error
          res.status(404)
          res.render('basic', { title: 'Error: Content not found', content: content, canonical: fullUrl})
        } else {
          res.redirect(301, req.originalUrl.replace(/\/$/, ''))
        }
      })
    }
  }
})

app.get('/search/', async function (req, res) {
  const fullUrl = rootURL + '/search/'
  const query = DOMPurify.sanitize(req.query.q)
  try {
    let buffer = ''
    const results = await findInFiles.find({'term': query, 'flags': 'ig'}, rootFolder, sourceFileExt + '$')
    buffer += '# Found ' + Object.keys(results).length + ' matches\n'
    const resultsFormatted = []
    for (const result in results) {
      const match = results[result]
      const link = result.replace(rootFolder, '').replace(sourceFileExt, '')
      if (link !== 'index') {
        resultsFormatted.push('* [' + link.replace(/-/g, ' ').replace(/ {3}/g, ' - ') + '](/' + link + ') (' + match.count + ')\n')
      }
    }
    const resultsSorted = resultsFormatted.sort()
    buffer += resultsSorted.join('')
    const dirty = md.render(buffer)
    const content = DOMPurify.sanitize(dirty, { USE_PROFILES: { html: true } })
    res.render('basic', { title: 'Tomasino Wiki - Search', content: content, canonical: fullUrl})
  } catch (_e) {
    const content = '<p>There was a problem loading the website. Please try again later.</p>'
    res.status(404)
    res.render('basic', { title: 'Error: Problem loading site', content: content, canonical: fullUrl})
  }
})

app.get('/track/', function(req, res) {
  const fullUrl = rootURL + req.originalUrl
  let files = fs.readdirSync(trackFolder)
  let buffer = '<h1>Tracking Values</h1><ul>'
  files.map(file => {
    let split = file.split('.')
    split.pop()
    let finalName = split.join('.')
    buffer += '<li><a href="/track/' + finalName + '">' + finalName + '</a></li>'
  })
  buffer += '</ul>'
  res.render('basic', { title: 'Tracking Values', content: buffer, canonical: fullUrl})
})

app.get('/track/:id', function(req, res){
  const fullUrl = rootURL + req.originalUrl
  const file = path.join(trackFolder, req.params.id) + '.csv'
  let buffer = ''

  try {
    const readstream = fs.createReadStream(file)
    const csvparse = readstream.pipe(parse({ delimiter: ',', from_line: 2 }))

    csvparse.on('data', (row) => {
      const date = row[0] + '/' + row[1] + '/' + row[2]
      const num = row[3]
      buffer += '{ x: new Date("' + date + '"), y:' + num + '},'
    })

    csvparse.on('finish', () => {
      buffer = buffer.slice(0, -1)
      let data = '{ name: "' + req.params.id + '", data: [ ' + buffer + ' ] }'
      res.render('track', { headline: 'Tracking: ' + req.params.id,title: 'Tracking: ' + req.params.id, content: data, canonical: fullUrl})
    })

    readstream.on('error', () => {
      const error = '<p>Entry not found. Please try again.</p>'
      const content = error
      res.status(404)
      res.render('basic', { title: 'Error: Content not found', content: content, canonical: fullUrl})
    })

  } catch (_e) {
    const error = '<p>Entry not found. Please try again.</p>'
    const content = error
    res.status(404)
    res.render('basic', { title: 'Error: Content not found', content: content, canonical: fullUrl})
  }
})

// Any link to a direct static resource will show it
app.use(express.static(path.join(__dirname, '/static')))

// Any other content directly linked will show as-is
app.use(express.static(rootFolder))

// Try anything else as a markdown file or show error page
app.get('*', function(req, res){
  const fullUrl = rootURL + req.originalUrl
  try {
    const file = path.join(rootFolder, decodeURIComponent(req.path)) + sourceFileExt
    const buffer = fs.readFileSync(file, { encoding: 'utf8' })
    renderFile(buffer, fullUrl, res)
  } catch (_e) {
    try {
      const file = path.join(rootFolder, decodeURIComponent(req.path), 'index') + sourceFileExt
      const buffer = fs.readFileSync(file, { encoding: 'utf8' })
      renderFile(buffer, fullUrl, res)
    } catch (_e) {
      fs.stat(path.join(rootFolder, decodeURIComponent(req.path)).replace(/\/$/, '') + sourceFileExt, (error) => {
        if (error) {
          const error = '<p>Entry not found. Please try again.</p>'
          const content = error
          res.status(404)
          res.render('basic', { title: 'Error: Content not found', content: content, canonical: fullUrl})
        } else {
          res.redirect(301, req.originalUrl.replace(/\/$/, ''))
        }
      })
    }
  }
})

function renderFile(buffer, fullUrl, res) {
  const parsed = parseFrontmatter(buffer)
  let markdownBody = parsed.content
  let prefix = ''

  if (isBookPath(fullUrl) && parsed.frontmatter) {
    prefix = renderBookMeta(parsed.frontmatter)
  }

  const env = {}
  const dirty = prefix + md.render(markdownBody, env)
  let content = DOMPurify.sanitize(dirty, { USE_PROFILES: { html: true } })
  if (isBookIndex(fullUrl)) {
    content = '<link rel="stylesheet" href="/books.css">' + content + '<script src="/books.js"></script>'
  }
  const pageTitle = parsed.frontmatter && parsed.frontmatter.title ? parsed.frontmatter.title : env.title
  const title = (pageTitle || 'Tomasino Wiki') + ' | Tomasino Wiki'
  res.render('basic', { title: title, content: content, canonical: fullUrl})
}

function isBookPath(fullUrl) {
  try {
    const u = new URL(fullUrl)
    return u.pathname.startsWith('/books/')
  } catch (_e) {
    return false
  }
}

function isBookIndex(fullUrl) {
  return isBookPath(fullUrl) && /^\/books\/(index)?$/.test(new URL(fullUrl).pathname)
}

function parseFrontmatter(raw) {
  if (!raw || !raw.startsWith('---\n')) {
    return { frontmatter: null, content: raw }
  }

  const end = raw.indexOf('\n---\n', 4)
  if (end === -1) {
    return { frontmatter: null, content: raw }
  }

  const block = raw.slice(4, end)
  const body = raw.slice(end + 5)
  const fm = {}

  block.split('\n').forEach((line) => {
    const idx = line.indexOf(':')
    if (idx === -1) return
    const key = line.slice(0, idx).trim()
    let value = line.slice(idx + 1).trim()
    if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) {
      value = value.slice(1, -1)
    }
    fm[key] = value
  })

  return { frontmatter: fm, content: body }
}

function renderBookMeta(fm) {
  const fields = [
    ['author', 'Author'],
    ['year', 'Year'],
    ['rating', 'Rating'],
    ['status', 'Status'],
    ['date_read', 'Date Read'],
    ['publisher', 'Publisher'],
    ['isbn13', 'ISBN13'],
    ['isbn10', 'ISBN10'],
    ['goodreads_id', 'Goodreads'],
    ['tags', 'Tags']
  ]

  const esc = (s) => String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')

  let html = '<section class="book-meta"><h1>' + esc(fm.title || 'Book') + '</h1><dl>'
  fields.forEach(([key, label]) => {
    if (!fm[key]) return
    if (key === 'rating') {
      html += '<dt>' + esc(label) + '</dt><dd>' + renderRating(fm[key], esc) + '</dd>'
      return
    }
    html += '<dt>' + esc(label) + '</dt><dd>' + esc(fm[key]) + '</dd>'
  })
  html += '</dl></section>'
  return html
}

function renderRating(raw, esc) {
  const n = Number(raw)
  if (!Number.isFinite(n)) {
    return esc(raw)
  }
  const clamped = Math.max(0, Math.min(5, n))
  const full = Math.floor(clamped)
  const half = clamped - full >= 0.5 ? 1 : 0
  const empty = 5 - full - half
  const stars = '★'.repeat(full) + (half ? '⯨' : '') + '☆'.repeat(empty)
  const ratingStr = clamped % 1 === 0 ? clamped.toFixed(0) : clamped.toFixed(1)
  return '<span class="book-stars" aria-label="' + esc(ratingStr + ' out of 5 stars') + '">' + stars + '</span> <span class="book-rating-num">' + esc(ratingStr) + '/5</span>'
}

app.listen(port, () => console.log(`listening on port ${port}!`))
