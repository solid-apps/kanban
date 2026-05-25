// kanban — a board view of your trackers. Each tracker is a column; drag cards
// (by the ⠿ handle, works on touch + mouse) between columns to move a task to
// another tracker, or within a column to reorder. Same SolidOS wf:Tracker model
// + location as tasks and pilot (/public/tracker/), so it's just a different
// view of the same data — edit here, see it in tasks/pilot, and vice-versa.

const boardEl = document.getElementById('board')
const TRACKERS = new URL('../../tracker/', location.href)

const authFetch = (url, opts) => ((window.xlogin && window.xlogin.authFetch) || fetch)(url, opts)
const loggedIn = () => !!(window.xlogin && window.xlogin.id)
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
const nowIso = () => new Date().toISOString()

const CONTEXT = {
  ical: 'http://www.w3.org/2002/12/cal/ical#', wf: 'http://www.w3.org/2005/01/wf/flow#', dct: 'http://purl.org/dc/terms/',
  summary: 'ical:summary', status: 'ical:status', created: 'dct:created', modified: 'ical:lastModified',
  title: 'dct:title', initialState: 'wf:initialState', issue: 'wf:issue', Tracker: 'wf:Tracker', Vtodo: 'ical:Vtodo'
}
const issuesOf = (d) => (d && (Array.isArray(d.issue) ? d.issue : (d.issue ? [d.issue] : []))) || []
const isDone = (it) => it.status === 'COMPLETED'
function ldpContains(doc) {
  const c = doc['ldp:contains'] || doc['http://www.w3.org/ns/ldp#contains'] || doc.contains || []
  return (Array.isArray(c) ? c : [c]).map((x) => (typeof x === 'string' ? x : x['@id'] || x.id)).filter(Boolean)
}

// --- pod I/O ---
let BOARD = []  // [{url, doc}]
async function loadBoard() {
  const r = await authFetch(TRACKERS, { headers: { Accept: 'application/ld+json' } })
  if (!r.ok) { BOARD = []; return }
  const urls = ldpContains(await r.json()).map((u) => new URL(u, TRACKERS).href).filter((u) => u.endsWith('.jsonld'))
  const out = []
  for (const u of urls) { try { const dr = await authFetch(u, { headers: { Accept: 'application/ld+json' } }); if (dr.ok) out.push({ url: u, doc: await dr.json() }) } catch { /* skip */ } }
  out.sort((a, b) => (a.doc.title || '').localeCompare(b.doc.title || ''))
  BOARD = out
}
async function saveDoc(url, doc) {
  const put = () => authFetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/ld+json' }, body: JSON.stringify(doc, null, 2) })
  let r = await put()
  if (!r.ok && (r.status === 404 || r.status === 409)) { await authFetch(TRACKERS, { method: 'PUT', headers: { 'Content-Type': 'text/turtle' }, body: '' }).catch(() => {}); r = await put() }
  if (!r.ok) throw new Error(`save failed (${r.status})`)
}
const colOf = (url) => BOARD.find((t) => t.url === url)
async function save(url) { const t = colOf(url); if (t) try { await saveDoc(url, t.doc) } catch (e) { toast(String(e.message || e)) } }

function toast(msg) { let t = document.querySelector('.toast'); if (!t) { t = document.createElement('div'); t.className = 'toast'; document.body.appendChild(t) } t.textContent = msg; t.classList.add('show'); setTimeout(() => t.classList.remove('show'), 1900) }

// --- render ---
async function render() {
  if (!loggedIn()) { boardEl.innerHTML = '<div class="signin-note">Sign in (login pill, bottom-right) to see your board.</div>'; return }
  boardEl.innerHTML = '<div class="loading">Loading…</div>'
  await loadBoard()
  paint()
}

function paint() {
  boardEl.innerHTML = ''
  BOARD.forEach((t) => boardEl.appendChild(column(t)))
  if (!BOARD.length) boardEl.innerHTML = '<div class="empty">No trackers yet. Tap “+ Column”.</div>'
}

function column(t) {
  const col = document.createElement('div')
  col.className = 'column'; col.dataset.url = t.url
  const open = issuesOf(t.doc).filter((i) => !isDone(i)).length
  col.innerHTML = `<div class="col-head"><span class="col-title">${esc(t.doc.title || '…')}</span><span class="col-count">${open}</span></div>
    <div class="cards"></div>
    <div class="add-card"><input class="card-input" placeholder="+ Add a card"></div>`
  const cards = col.querySelector('.cards')
  issuesOf(t.doc).forEach((it) => cards.appendChild(card(t, it)))
  const input = col.querySelector('.card-input')
  input.onkeydown = async (e) => {
    if (e.key !== 'Enter') return
    const v = input.value.trim(); if (!v) return
    t.doc.issue = [...issuesOf(t.doc), { '@id': '#Iss' + Date.now(), '@type': issuesOf(t.doc)[0]?.['@type'] || 'Vtodo', summary: v, status: t.doc.initialState || 'NEEDS-ACTION', created: nowIso(), modified: nowIso() }]
    input.value = ''; await save(t.url); paint()
  }
  return col
}

function card(t, it) {
  const el = document.createElement('div')
  el.className = 'card' + (isDone(it) ? ' done' : '')
  el.dataset.id = it['@id']
  el.innerHTML = `<span class="grip" title="Drag">⠿</span><span class="check">${isDone(it) ? '✓' : ''}</span><span class="ctext">${esc(it.summary || '')}</span><button class="cx" title="Delete">×</button>`
  el.querySelector('.check').onclick = async () => { it.status = isDone(it) ? 'NEEDS-ACTION' : 'COMPLETED'; it.modified = nowIso(); await save(t.url); paint() }
  el.querySelector('.ctext').onclick = async () => { const v = prompt('Edit card', it.summary); if (v == null) return; it.summary = v.trim(); it.modified = nowIso(); await save(t.url); paint() }
  el.querySelector('.cx').onclick = async () => { t.doc.issue = issuesOf(t.doc).filter((x) => x['@id'] !== it['@id']); await save(t.url); paint() }
  el.querySelector('.grip').addEventListener('pointerdown', (e) => startDrag(e, t.url, it, el))
  return el
}

// --- pointer drag (touch + mouse) ---
let drag = null
function startDrag(e, srcUrl, issue, cardEl) {
  e.preventDefault()
  const rect = cardEl.getBoundingClientRect()
  const ghost = cardEl.cloneNode(true); ghost.classList.add('ghost'); ghost.style.width = rect.width + 'px'
  document.body.appendChild(ghost)
  drag = { srcUrl, id: issue['@id'], ghost, cardEl, dx: e.clientX - rect.left, dy: e.clientY - rect.top }
  cardEl.classList.add('dragging')
  positionGhost(e)
  document.addEventListener('pointermove', onMove)
  document.addEventListener('pointerup', onUp)
}
function positionGhost(e) { drag.ghost.style.left = (e.clientX - drag.dx) + 'px'; drag.ghost.style.top = (e.clientY - drag.dy) + 'px' }
function onMove(e) {
  if (!drag) return
  positionGhost(e)
  document.querySelectorAll('.column.over').forEach((c) => c.classList.remove('over'))
  const col = document.elementFromPoint(e.clientX, e.clientY)?.closest('.column')
  if (col) col.classList.add('over')
}
async function onUp(e) {
  if (!drag) return
  const { srcUrl, id, ghost, cardEl } = drag
  ghost.style.display = 'none'
  const under = document.elementFromPoint(e.clientX, e.clientY)
  const col = under?.closest('.column')
  cleanup()
  if (!col) { paint(); return }
  const dstUrl = col.dataset.url
  // insert before the first card whose midpoint is below the drop point
  const others = [...col.querySelectorAll('.card')].filter((c) => c.dataset.id !== id)
  let beforeId = null
  for (const c of others) { const r = c.getBoundingClientRect(); if (e.clientY < r.top + r.height / 2) { beforeId = c.dataset.id; break } }
  await moveCard(srcUrl, id, dstUrl, beforeId)
  function cleanup() { ghost.remove(); cardEl.classList.remove('dragging'); document.querySelectorAll('.column.over').forEach((c) => c.classList.remove('over')); document.removeEventListener('pointermove', onMove); document.removeEventListener('pointerup', onUp); drag = null }
}
function insertAt(arr, item, beforeId) {
  const f = arr.filter((x) => x['@id'] !== item['@id'])
  if (!beforeId) return [...f, item]
  const i = f.findIndex((x) => x['@id'] === beforeId)
  return i < 0 ? [...f, item] : [...f.slice(0, i), item, ...f.slice(i)]
}
async function moveCard(srcUrl, id, dstUrl, beforeId) {
  const src = colOf(srcUrl), dst = colOf(dstUrl)
  if (!src || !dst) { paint(); return }
  const it = issuesOf(src.doc).find((x) => x['@id'] === id); if (!it) { paint(); return }
  it.modified = nowIso()
  if (src === dst) { dst.doc.issue = insertAt(issuesOf(dst.doc), it, beforeId); await save(dstUrl) }
  else { src.doc.issue = issuesOf(src.doc).filter((x) => x['@id'] !== id); dst.doc.issue = insertAt(issuesOf(dst.doc), it, beforeId); await save(srcUrl); await save(dstUrl) }
  paint()
}

document.getElementById('addCol').onclick = async () => {
  const name = prompt('New column (tracker) name?'); if (!name) return
  const slug = name.toLowerCase().replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '') || 'tracker'
  try {
    await saveDoc(new URL(slug + '-data.jsonld', TRACKERS).href, { '@context': CONTEXT, '@id': '#this', '@type': 'Tracker', title: name, created: nowIso(), initialState: 'NEEDS-ACTION', issue: [] })
    await render()
  } catch (e) { toast(String(e.message || e)) }
}

render()
document.addEventListener('xlogin', render)
document.addEventListener('xlogout', render)
