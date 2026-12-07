import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { rateLimit } from 'express-rate-limit'
import { readFile, writeFile, rename } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import pg from 'pg'

const app = express()
const port = Number(process.env.PORT) || 3000
const dataPath = fileURLToPath(new URL('./data.json', import.meta.url))
const jwtSecret = process.env.JWT_SECRET
const campus = 'BMS Institute of Technology and Management'
const { Pool } = pg
const databaseUrl = process.env.DATABASE_URL_POOLED || process.env.DATABASE_URL
const pool = databaseUrl ? new Pool({ connectionString: databaseUrl, ssl: { rejectUnauthorized: false }, max: 5 }) : null

app.use(helmet({ contentSecurityPolicy: false }))
app.use(cors({ origin: process.env.FRONTEND_ORIGIN || 'http://localhost:5173' }))
app.use(express.json({ limit: '1mb' }))

async function getData() {
  if (pool) {
    const { rows } = await pool.query('SELECT data FROM campus_directory WHERE id = 1')
    if (rows[0]) return rows[0].data
  }
  return JSON.parse(await readFile(dataPath, 'utf8'))
}

async function saveData(data) {
  if (pool) {
    await pool.query('INSERT INTO campus_directory (id, data, updated_at) VALUES (1, $1::jsonb, NOW()) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()', [JSON.stringify(data)])
    return
  }
  const tempPath = `${dataPath}.tmp`
  await writeFile(tempPath, `${JSON.stringify(data, null, 2)}\n`, 'utf8')
  await rename(tempPath, dataPath)
}

async function initializeStore() {
  if (!pool) return
  await pool.query('CREATE TABLE IF NOT EXISTS campus_directory (id SMALLINT PRIMARY KEY CHECK (id = 1), data JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())')
  const { rows } = await pool.query('SELECT id FROM campus_directory WHERE id = 1')
  if (!rows.length) {
    const seed = JSON.parse(await readFile(dataPath, 'utf8'))
    await saveData(seed)
    console.log('Seeded the campus directory in PostgreSQL.')
  } else {
    const { rows: currentRows } = await pool.query('SELECT data FROM campus_directory WHERE id = 1')
    const current = currentRows[0].data
    const seed = JSON.parse(await readFile(dataPath, 'utf8'))
    let changed = false
    const positionCounts = new Map()
    for (const block of current.blocks) {
      const key = `${Number(block.latitude).toFixed(6)},${Number(block.longitude).toFixed(6)}`
      positionCounts.set(key, (positionCounts.get(key) || 0) + 1)
    }
    for (const block of current.blocks) {
      const seedBlock = seed.blocks.find((item) => item.common_name === block.common_name)
      const key = `${Number(block.latitude).toFixed(6)},${Number(block.longitude).toFixed(6)}`
      const validCoordinates = Number.isFinite(Number(block.latitude)) && Number.isFinite(Number(block.longitude))
      if (seedBlock && (!validCoordinates || (positionCounts.get(key) > 1 && !block.coordinates_verified) || (!block.coordinates_verified && seedBlock.coordinates_verified))) {
        block.latitude = seedBlock.latitude
        block.longitude = seedBlock.longitude
        block.coordinates_verified = Boolean(seedBlock.coordinates_verified)
        changed = true
      }
    }
    if (changed) await saveData(current)
  }
}

const clean = (value) => String(value || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim()
function blockDestinations(data) {
  return data.blocks.map((block, blockIndex) => ({
    id: `block:${blockIndex}`,
    kind: 'block',
    common_name: block.common_name,
    name_or_function: block.common_name,
    block: block.common_name,
    blockNames: [block.common_name, ...(block.official_other_names || [])],
    blockIndex,
    latitude: Number(block.latitude) || null,
    longitude: Number(block.longitude) || null,
    coordinates_verified: Boolean(block.coordinates_verified),
    room_count: Object.values(block.floors || {}).reduce((count, floor) => count + floor.length, 0),
  }))
}

function addBlockRooms(data, destination) {
  const block = data.blocks[destination.blockIndex]
  return {
    ...destination,
    floors: Object.entries(block.floors || {}).map(([floor, rooms]) => ({
      floor,
      rooms: rooms.map((room, roomIndex) => ({
        ...room,
        id: `room:${destination.blockIndex}:${floor}:${roomIndex}`,
        kind: 'room',
        block: block.common_name,
        latitude: block.latitude,
        longitude: block.longitude,
        coordinates_verified: Boolean(block.coordinates_verified),
        floor,
      })),
    })),
  }
}

function flattenRooms(data) {
  return data.blocks.flatMap((block, blockIndex) => Object.entries(block.floors || {}).flatMap(([floor, rooms]) =>
    rooms.map((room, roomIndex) => ({
      id: `room:${blockIndex}:${floor}:${roomIndex}`,
      kind: 'room',
      blockIndex,
      block: block.common_name,
      blockNames: [block.common_name, ...(block.official_other_names || [])],
      blockNotes: block.notes || '',
      latitude: Number(block.latitude) || null,
      longitude: Number(block.longitude) || null,
      floor,
      ...room,
    })),
  ))
}

function blockQueryMatches(query, block) {
  const q = clean(query)
  const words = q.split(' ').filter(Boolean)
  if (words.length < 2) return false
  return block.blockNames.some((name) => {
    const alias = clean(name)
    const compactAlias = alias.replaceAll(' ', '')
    const compactQuery = q.replaceAll(' ', '')
    return alias === q || alias.startsWith(`${q} `) || compactAlias.includes(compactQuery) || words.every((word) => alias.split(' ').some((part) => part.startsWith(word)))
  })
}

function score(query, item) {
  const q = clean(query)
  if (!q) return 0
  const fields = [item.room_number, item.name_or_function, item.blockNotes, ...(item.blockNames || [])].map(clean).filter(Boolean)
  if (fields.some((field) => field === q)) return 1
  if (fields.some((field) => field.startsWith(q))) return 0.96
  if (fields.some((field) => field.includes(q))) return 0.88
  const words = q.split(' ').filter(Boolean)
  const allText = fields.join(' ')
  const matched = words.filter((word) => allText.split(' ').some((part) => part === word || part.startsWith(word))).length
  const coverage = matched / words.length
  if (coverage === 1) return words.length > 1 ? 0.76 : 0.68
  return coverage * 0.48
}

function typeaheadStartsWith(query, item) {
  const q = clean(query)
  if (!q) return false
  return [item.room_number, item.name_or_function, item.common_name, ...(item.blockNames || [])]
    .some((value) => clean(value).startsWith(q))
}

function adminOnly(req, res, next) {
  if (!jwtSecret) return res.status(503).json({ error: 'Admin access is not configured. Set JWT_SECRET in the backend environment.' })
  const token = req.headers.authorization?.replace(/^Bearer\s+/i, '')
  try {
    const payload = jwt.verify(token, jwtSecret)
    if (payload.role !== 'admin') throw new Error('Invalid role')
    req.admin = payload
    next()
  } catch {
    res.status(401).json({ error: 'Admin sign in required.' })
  }
}

app.get('/api/health', (_req, res) => res.json({ status: 'ok', service: 'bmsitm-campus-navigation-api' }))
app.get('/api/blocks', async (_req, res, next) => {
  try { res.json(await getData()) } catch (error) { next(error) }
})

app.get('/api/search', async (req, res, next) => {
  try {
    const query = String(req.query.q || '').trim()
    if (!query) return res.json([])
    const data = await getData()
    const blocks = blockDestinations(data)
    const blockMatches = blocks.filter((block) => blockQueryMatches(query, block))
    if (blockMatches.length) return res.json(blockMatches)
    const rooms = flattenRooms(data)
    if (clean(query).length === 1) {
      const matches = blocks.filter((block) => typeaheadStartsWith(query, block))
        .concat(rooms.filter((room) => typeaheadStartsWith(query, room)))
      return res.json(matches.slice(0, 30))
    }
    res.json(rooms.map((room) => ({ ...room, relevance: score(query, room) }))
      .filter((room) => room.relevance >= 0.45)
      .sort((a, b) => b.relevance - a.relevance || a.room_number.localeCompare(b.room_number))
      .slice(0, 30))
  } catch (error) { next(error) }
})

app.post('/api/navigate', async (req, res, next) => {
  try {
    const query = String(req.body?.query || '').trim()
    if (query.length < 1 || query.length > 120) return res.status(400).json({ error: 'Enter a destination between 1 and 120 characters.' })
    const data = await getData()
    const blocks = blockDestinations(data)
    const requestedId = String(req.body?.destinationId || '')
    const chosenBlock = blocks.find((block) => block.id === requestedId)
    if (chosenBlock) {
      const destination = addBlockRooms(data, chosenBlock)
      return res.json({ destination, directions: `Go to ${chosenBlock.common_name}.`, map: { provider: 'OpenStreetMap', campus, latitude: chosenBlock.latitude, longitude: chosenBlock.longitude } })
    }
    const blockMatch = blocks.find((block) => blockQueryMatches(query, block))
    if (blockMatch) {
      const destination = addBlockRooms(data, blockMatch)
      return res.json({ destination, directions: `Go to ${blockMatch.common_name}.`, map: { provider: 'OpenStreetMap', campus, latitude: blockMatch.latitude, longitude: blockMatch.longitude } })
    }
    const rooms = flattenRooms(data)
    const chosenRoom = rooms.find((room) => room.id === requestedId)
    const ranked = rooms.map((room) => ({ ...room, relevance: score(query, room) })).sort((a, b) => b.relevance - a.relevance || a.room_number.localeCompare(b.room_number))
    let selected = chosenRoom || (ranked[0]?.relevance >= 0.55 ? ranked[0] : null)

    // Gemini may disambiguate natural-language requests, but can only select from known rooms.
    if (!selected && process.env.GEMINI_API_KEY) {
      const candidates = ranked.slice(0, 70).map(({ id, room_number, name_or_function, block, floor }) => ({ id, room_number, name: name_or_function, block, floor }))
      const prompt = `Select the one campus destination that best matches the user's request. Only select a candidate when the request clearly refers to it. Never invent a location. Reply with only JSON: {"id":"candidate id"} or {"id":null}.\nRequest: ${query}\nCandidates: ${JSON.stringify(candidates)}`
      const model = process.env.GEMINI_MODEL || 'gemini-3.6-flash'
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(process.env.GEMINI_API_KEY)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0 } }),
      })
      if (response.ok) {
        const payload = await response.json()
        const text = payload.candidates?.[0]?.content?.parts?.[0]?.text || '{}'
        try { const { id } = JSON.parse(text); selected = candidates.find((item) => item.id === id) || null } catch { /* stay on deterministic suggestions */ }
      }
    }
    if (!selected) return res.status(404).json({ error: 'No clear match found. Choose a suggestion or search by block, room name, or room number.', suggestions: ranked.slice(0, 5) })
    res.json({ destination: selected, directions: `Go to ${selected.block}. Continue to the ${selected.floor.replaceAll('_', ' ').replace(/ Floor$/, ' floor')}, then look for room ${selected.room_number}.`, map: { provider: 'OpenStreetMap', campus, latitude: selected.latitude, longitude: selected.longitude } })
  } catch (error) { next(error) }
})

app.post('/api/admin/login', rateLimit({ windowMs: 15 * 60 * 1000, limit: 8, standardHeaders: 'draft-7', legacyHeaders: false }), async (req, res) => {
  const { ADMIN_EMAIL, ADMIN_PASSWORD_HASH } = process.env
  if (!jwtSecret || !ADMIN_EMAIL || !ADMIN_PASSWORD_HASH) return res.status(503).json({ error: 'Admin access is not configured. Set ADMIN_EMAIL, ADMIN_PASSWORD_HASH, and JWT_SECRET.' })
  const email = String(req.body?.email || '').trim().toLowerCase()
  const password = String(req.body?.password || '')
  const validEmail = email === ADMIN_EMAIL.toLowerCase()
  const validPassword = await bcrypt.compare(password, ADMIN_PASSWORD_HASH).catch(() => false)
  if (!validEmail || !validPassword) return res.status(401).json({ error: 'Email or password is incorrect.' })
  res.json({ token: jwt.sign({ role: 'admin', email }, jwtSecret, { expiresIn: '8h' }), email })
})

app.get('/api/admin/session', adminOnly, (req, res) => res.json({ email: req.admin.email, role: 'admin' }))
app.post('/api/admin/blocks', adminOnly, async (req, res, next) => {
  try {
    const block = req.body
    const latitude = Number(block?.latitude); const longitude = Number(block?.longitude)
    if (!block?.common_name?.trim()) return res.status(400).json({ error: 'Block name is required.' })
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) return res.status(400).json({ error: 'Enter valid latitude and longitude for this block.' })
    const data = await getData()
    data.blocks.push({ common_name: block.common_name.trim(), official_other_names: block.official_other_names || [], room_prefix: block.room_prefix || '', floors: block.floors || { Ground_Floor: [] }, notes: block.notes || '', latitude, longitude, coordinates_verified: Boolean(block.coordinates_verified) })
    await saveData(data)
    res.status(201).json(data.blocks.at(-1))
  } catch (error) { next(error) }
})
app.patch('/api/admin/blocks/:blockIndex', adminOnly, async (req, res, next) => {
  try {
    const data = await getData(); const block = data.blocks[Number(req.params.blockIndex)]
    if (!block) return res.status(404).json({ error: 'Block not found.' })
    Object.assign(block, req.body); await saveData(data); res.json(block)
  } catch (error) { next(error) }
})
app.delete('/api/admin/blocks/:blockIndex', adminOnly, async (req, res, next) => {
  try {
    const data = await getData(); const index = Number(req.params.blockIndex)
    if (!data.blocks[index]) return res.status(404).json({ error: 'Block not found.' })
    data.blocks.splice(index, 1); await saveData(data); res.status(204).end()
  } catch (error) { next(error) }
})
app.post('/api/admin/blocks/:blockIndex/rooms', adminOnly, async (req, res, next) => {
  try {
    const data = await getData(); const block = data.blocks[Number(req.params.blockIndex)]
    const { floor, room_number, name_or_function, area_sqm = null } = req.body || {}
    if (!block) return res.status(404).json({ error: 'Block not found.' })
    if (!floor?.trim() || !room_number?.trim() || !name_or_function?.trim()) return res.status(400).json({ error: 'Floor, room number, and room name are required.' })
    block.floors ||= {}; block.floors[floor] ||= []
    const room = { room_number: room_number.trim(), name_or_function: name_or_function.trim(), area_sqm }
    block.floors[floor].push(room); await saveData(data); res.status(201).json(room)
  } catch (error) { next(error) }
})
app.patch('/api/admin/blocks/:blockIndex/rooms/:floor/:roomIndex', adminOnly, async (req, res, next) => {
  try {
    const data = await getData(); const rooms = data.blocks[Number(req.params.blockIndex)]?.floors?.[req.params.floor]; const room = rooms?.[Number(req.params.roomIndex)]
    if (!room) return res.status(404).json({ error: 'Room not found.' })
    Object.assign(room, req.body); await saveData(data); res.json(room)
  } catch (error) { next(error) }
})
app.delete('/api/admin/blocks/:blockIndex/rooms/:floor/:roomIndex', adminOnly, async (req, res, next) => {
  try {
    const data = await getData(); const rooms = data.blocks[Number(req.params.blockIndex)]?.floors?.[req.params.floor]; const index = Number(req.params.roomIndex)
    if (!rooms?.[index]) return res.status(404).json({ error: 'Room not found.' })
    rooms.splice(index, 1); await saveData(data); res.status(204).end()
  } catch (error) { next(error) }
})

app.use((error, _req, res, _next) => {
  console.error(error)
  res.status(500).json({ error: 'Something went wrong while handling the request.' })
})

initializeStore().then(() => {
  app.listen(port, () => console.log(`Campus navigation API listening on port ${port}`))
}).catch((error) => {
  console.error('Could not initialize the campus directory store:', error.message)
  process.exit(1)
})
