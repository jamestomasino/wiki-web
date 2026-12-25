/* eslint-env browser */
// Sorting and filtering for the books index. The table works as it is without this.
(function () {
  const table = document.querySelector('table')
  if (!table || !table.tHead || !table.tBodies.length) return

  const body = table.tBodies[0]
  const headings = Array.from(table.tHead.rows[0].cells)
  const names = headings.map((th) => th.textContent.trim().toLowerCase())
  const collator = new Intl.Collator('en', { numeric: true })
  const letters = { æ: 'ae', œ: 'oe', ø: 'o', ð: 'd', þ: 'th', ł: 'l', ß: 'ss' }

  // Ignore case, accents and apostrophes, including the curly ones the wiki puts in.
  function plain(text) {
    return text.normalize('NFKD').toLowerCase()
      .replace(/[\p{M}'‘’]/gu, '')
      .replace(/[“”]/g, '"')
      .replace(/[‐-―]/g, '-')
      .replace(/[æœøðþłß]/g, (c) => letters[c])
      .replace(/\s+/g, ' ')
      .trim()
  }

  // "Discworld #2" sorts by name, then by number. "#1-3" comes after "#1".
  function sortKey(text, name) {
    const series = name === 'series' && text.match(/^(.*) #(\d+(?:\.\d+)?)(?:-(\d+(?:\.\d+)?))?$/)
    return series
      ? { text: series[1], from: Number(series[2]), to: Number(series[3] || 0) }
      : { text: text, from: -1, to: 0 }
  }

  const rows = Array.from(body.rows, (tr) => {
    const cells = Array.from(tr.cells, (td) => plain(td.textContent))
    return { tr: tr, text: cells.join('\n'), keys: cells.map((text, i) => sortKey(text, names[i])) }
  })

  function compare(a, b, column, direction) {
    const x = a.keys[column]
    const y = b.keys[column]
    // Blanks stay at the end whichever way the column is sorted.
    if (!x.text || !y.text) return !x.text - !y.text
    return direction * (collator.compare(x.text, y.text) || x.from - y.from || x.to - y.to)
  }

  function sortBy(column, direction) {
    // Ties, such as one author's books, always read forwards.
    const others = headings.map((_th, i) => i).filter((i) => i !== column)
    rows.sort((a, b) => others.reduce((result, i) => result || compare(a, b, i, 1),
      compare(a, b, column, direction)))
    body.append(...rows.map((row) => row.tr))
    headings.forEach((th, i) => {
      if (i === column) th.setAttribute('aria-sort', direction === 1 ? 'ascending' : 'descending')
      else th.removeAttribute('aria-sort')
    })
  }

  headings.forEach((th, i) => {
    const button = document.createElement('button')
    const arrow = document.createElement('span')
    button.type = 'button'
    button.textContent = th.textContent
    arrow.setAttribute('aria-hidden', 'true')
    button.append(arrow)
    button.addEventListener('click', () => {
      sortBy(i, th.getAttribute('aria-sort') === 'ascending' ? -1 : 1)
    })
    th.replaceChildren(button)
  })

  const search = document.createElement('div')
  search.className = 'books-search'
  search.setAttribute('role', 'search')
  search.innerHTML = '<label for="books-filter">Search books</label>' +
    '<input id="books-filter" type="search" autocomplete="off" spellcheck="false">' +
    '<p role="status"></p>'
  const input = search.querySelector('input')
  const status = search.querySelector('p')

  function filter() {
    const words = plain(input.value).split(' ')
    let count = 0
    rows.forEach((row) => {
      const match = words.every((word) => row.text.includes(word))
      row.tr.hidden = !match
      if (match) count++
    })
    const total = rows.length.toLocaleString('en') + ' books'
    if (!plain(input.value)) status.textContent = total
    else status.textContent = count ? count.toLocaleString('en') + ' of ' + total : 'No books match'
  }

  input.addEventListener('input', filter)
  table.before(search)
  sortBy(0, 1)
  filter()
})()
