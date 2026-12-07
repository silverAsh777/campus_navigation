import { useEffect, useRef, useState } from 'react'
import { MapContainer, Marker, TileLayer, Tooltip, useMap } from 'react-leaflet'
import L from 'leaflet'
import { gsap } from 'gsap'
import { FiArrowUpRight, FiNavigation, FiSearch, FiMapPin, FiLayers, FiClock, FiShield, FiPlus, FiTrash2, FiEdit2, FiLogOut, FiX, FiCheck, FiCompass } from 'react-icons/fi'
import 'leaflet/dist/leaflet.css'
import './admin.css'
import { resolveBlockPin } from './defaultBlockPins.js'

const API = import.meta.env.VITE_API_URL || 'http://localhost:3000'
const CAMPUS = [Number(import.meta.env.VITE_CAMPUS_LAT) || 13.1335, Number(import.meta.env.VITE_CAMPUS_LNG) || 77.5685]
const campusIcon = L.divIcon({ className: 'map-marker-wrap', html: '<span class="campus-marker"><i></i></span>', iconSize: [30, 30], iconAnchor: [15, 15] })
const youIcon = L.divIcon({ className: 'map-marker-wrap', html: '<span class="you-marker"><i></i></span>', iconSize: [24, 24], iconAnchor: [12, 12] })

async function api(path, options = {}, token) {
  const response = await fetch(`${API}${path}`, { ...options, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers } })
  if (response.status === 204) return null
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.error || 'Could not reach the campus navigation service.')
  return body
}

function MapFocus({ target, destination }) {
  const map = useMap()
  useEffect(() => {
    if (!target) return
    const frame = requestAnimationFrame(() => {
      map.invalidateSize({ pan: false })
      map.setView(target, destination ? 19 : 16, { animate: true, duration: 0.8 })
    })
    return () => cancelAnimationFrame(frame)
  }, [map, target?.[0], target?.[1], destination?.id])
  return null
}

function CampusMap({ position, destination, targetPin }) {
  const target = targetPin?.point || CAMPUS
  const center = destination ? target : (position || CAMPUS)
  return <MapContainer key={`${destination?.id || 'campus-overview'}:${target[0]}:${target[1]}`} center={center} zoom={16} scrollWheelZoom className="campus-map">
    <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
    <Marker position={target} icon={campusIcon}>
      <Tooltip direction="top" offset={[0, -12]}>{destination?.block || 'BMSIT&M campus'}{targetPin?.approximate ? ' · approximate pin' : ''}</Tooltip>
    </Marker>
    {position && <Marker position={position} icon={youIcon} />}
    <MapFocus target={destination ? target : (position || CAMPUS)} destination={destination} />
  </MapContainer>
}

function useCampusData() {
  const [blocks, setBlocks] = useState([])
  const reload = async () => { const data = await api('/api/blocks'); setBlocks(data.blocks || []); return data.blocks || [] }
  useEffect(() => { reload().catch(() => setBlocks([])) }, [])
  return [blocks, setBlocks, reload]
}

function Landing() {
  const [blocks, , reload] = useCampusData()
  const [query, setQuery] = useState('')
  const [suggestions, setSuggestions] = useState([])
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [position, setPosition] = useState(null)
  const hero = useRef(null)
  useEffect(() => { const ctx = gsap.context(() => gsap.from('.hero-in', { y: 24, opacity: 0, duration: .7, stagger: .1, ease: 'power3.out' }), hero); return () => ctx.revert() }, [])
  useEffect(() => {
    if (query.trim().length < 1) { setSuggestions([]); return }
    let current = true
    const timer = setTimeout(() => api(`/api/search?q=${encodeURIComponent(query)}`).then((items) => { if (current) setSuggestions(items) }).catch(() => { if (current) setSuggestions([]) }), 140)
    return () => { current = false; clearTimeout(timer) }
  }, [query])
  useEffect(() => {
    if (!navigator.geolocation) return
    const watch = navigator.geolocation.watchPosition(({ coords }) => setPosition([coords.latitude, coords.longitude]), () => {}, { enableHighAccuracy: true, maximumAge: 15000 })
    return () => navigator.geolocation.clearWatch(watch)
  }, [])

  const navigate = async (choice) => {
    setBusy(true); setError(''); setSuggestions([])
    try {
      const data = await api('/api/navigate', { method: 'POST', body: JSON.stringify(choice?.id ? { query: choice.room_number || choice.common_name, destinationId: choice.id } : { query: choice || query }) })
      setResult(data); setQuery(data.destination.kind === 'block' ? data.destination.common_name : data.destination.name_or_function)
    } catch (e) { setError(e.message) }
    finally { setBusy(false) }
  }
  const target = result?.destination?.latitude && result?.destination?.longitude ? [result.destination.latitude, result.destination.longitude] : CAMPUS
  const targetPin = resolveBlockPin(result?.destination, blocks)
  const mapTarget = targetPin?.point || target
  const outdoorUrl = position ? `https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=${position[0]}%2C${position[1]}%3B${mapTarget[0]}%2C${mapTarget[1]}` : `https://www.openstreetmap.org/search?query=${encodeURIComponent(`${result?.destination?.block || 'BMS Institute of Technology and Management'} Bengaluru`)}`

  return <div className="site-shell">
    <header className="topbar"><a className="brand" href="/"><span className="brand-mark">B</span><span>BMSIT<span className="brand-light">&amp;M</span><small>CAMPUS NAVIGATION</small></span></a><a className="admin-link" href="/admin"><FiShield /> Admin</a></header>
    <main ref={hero}>
      <section className="hero-section">
        <div className="hero-copy hero-in"><div className="overline"><span></span> YOUR CAMPUS, WITHIN REACH</div><h1>Find your place<br /><em>on campus.</em></h1><p>Search a block, classroom, lab or office. We’ll help you find the building and the right floor.</p>
          <form className="search-box" onSubmit={(e) => { e.preventDefault(); navigate() }}>
            <FiSearch className="search-icon" /><input value={query} onChange={(e) => { setQuery(e.target.value); setResult(null); setError('') }} placeholder="Try “Mechanical lab” or “A-023”" aria-label="Search campus destination" />
            {query && <button type="button" className="clear-query" onClick={() => { setQuery(''); setResult(null) }} aria-label="Clear search"><FiX /></button>}
            <button className="search-submit" disabled={busy || query.trim().length < 2}>{busy ? <span className="spinner" /> : <><span>Find it</span><FiArrowUpRight /></>}</button>
            {!result && suggestions.length > 0 && <div className="suggestion-list">{suggestions.map((s) => <button type="button" key={s.id} onClick={() => navigate(s)}><span className="suggestion-icon"><FiMapPin /></span><span><strong>{s.kind === 'block' ? s.common_name : s.name_or_function}</strong><small>{s.kind === 'block' ? `${s.blockNames.slice(1).join(' · ') || 'Campus block'} · ${s.room_count} rooms` : `${s.block} · ${s.room_number} · ${s.floor.replaceAll('_', ' ')}`}</small></span><FiArrowUpRight className="suggestion-arrow" /></button>)}</div>}
          </form>
          {error && <p className="search-error">{error}</p>}
          <div className="hero-meta"><span><FiCompass /> {blocks.length || 4} campus blocks</span><span><FiLayers /> Indoor room directory</span><span><FiNavigation /> Live GPS</span></div>
        </div>
        <div className="hero-map hero-in"><div className="map-top-label"><span className="live-pulse"></span> CAMPUS MAP <span className="map-small-label">OPENSTREETMAP</span></div><CampusMap position={position} destination={result?.destination} targetPin={targetPin} /><div className="map-caption"><span className="map-caption-dot" /> {result?.destination?.block || 'BMSIT&M campus'} <span className="map-caption-note">{targetPin?.approximate ? 'Approximate block pin' : position ? 'GPS active' : 'Enable location for GPS'}</span></div></div>
      </section>
      {result && <section className="route-card" id="route"><div className="route-icon"><FiNavigation /></div><div className="route-main"><div className="overline">YOUR DESTINATION</div><h2>{result.destination.kind === 'block' ? result.destination.common_name : result.destination.name_or_function}</h2><p>{result.destination.kind === 'block' ? `${result.destination.room_count} rooms · ${Object.keys(blocks.find((b) => b.common_name === result.destination.block)?.floors || {}).length} floors` : `${result.destination.block} · ${result.destination.room_number}`}</p><div className="route-steps"><div><span className="step-pin"><FiMapPin /></span><span><strong>Head to {result.destination.block}</strong><small>Map pin marks this block</small></span></div>{result.destination.kind !== 'block' && <><i /><div><span className="step-floor"><FiLayers /></span><span><strong>{result.destination.floor.replaceAll('_', ' ').replace(/ Floor$/, ' floor')} · Room {result.destination.room_number}</strong><small>Follow floor signs inside the building</small></span></div></>}</div><a className="outdoor-link" href={outdoorUrl} target="_blank" rel="noreferrer"><FiNavigation /> Get directions to {result.destination.block} <FiArrowUpRight /></a></div><div className="route-side"><span>OUTDOOR MAP</span><strong>OSM</strong><small>Open route planner</small><FiClock /></div></section>}
      {result?.destination.kind === 'block' && <section className="block-rooms-panel"><div className="block-rooms-heading"><div><div className="overline">INSIDE THIS BLOCK</div><h2>{result.destination.common_name}</h2></div><span>{result.destination.room_count} rooms &amp; places</span></div>{result.destination.floors.map(({ floor, rooms }) => <div className="public-floor" key={floor}><div className="public-floor-title"><FiLayers /><strong>{floor.replaceAll('_', ' ').replace(/ Floor$/, ' floor')}</strong><span>{rooms.length}</span></div><div className="public-room-list">{rooms.map((room) => <div className="public-room-row" key={room.id}><div className="public-room-number">{room.room_number}</div><div className="public-room-name">{room.name_or_function}</div><button onClick={() => navigate(room)}><FiNavigation /> Directions</button></div>)}</div></div>)}</section>}
      <section className="block-section"><div className="section-heading"><div><div className="overline">EXPLORE BMSIT&amp;M</div><h2>Campus directory</h2></div><span>{blocks.reduce((n, b) => n + Object.values(b.floors || {}).reduce((m, rooms) => m + rooms.length, 0), 0)} places listed</span></div><div className="block-grid">{blocks.map((block, i) => <button className="block-card" key={block.common_name} onClick={() => { setQuery(block.common_name); navigate(block.common_name) }}><div className="block-index">0{i + 1}<span><FiArrowUpRight /></span></div><h3>{block.common_name}</h3><p>{block.official_other_names?.[0] || block.notes || 'Explore rooms and services'}</p><div className="block-floor-count"><FiLayers /> {Object.values(block.floors || {}).reduce((n, floor) => n + floor.length, 0)} rooms <span>·</span> {Object.keys(block.floors || {}).length} floors</div></button>)}</div></section>
      <footer><span>BUILT FOR BMSIT&amp;M</span><span>Maps © OpenStreetMap contributors</span><a href="/admin">Admin portal <FiArrowUpRight /></a></footer>
    </main>
  </div>
}

function Admin() {
  const [blocks, setBlocks, reload] = useCampusData()
  const [token, setToken] = useState(sessionStorage.getItem('adminToken') || '')
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [error, setError] = useState('')
  const [active, setActive] = useState(0); const [roomEdit, setRoomEdit] = useState(null); const [newRoom, setNewRoom] = useState(false); const [newBlock, setNewBlock] = useState(false); const [editingBlock, setEditingBlock] = useState(false)
  const auth = async (path, method = 'GET', body) => api(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) }, token)
  useEffect(() => { if (token) auth('/api/admin/session').then((session) => { setEmail(session.email); return reload() }).catch(() => { sessionStorage.removeItem('adminToken'); setToken('') }) }, [])
  const login = async (e) => { e.preventDefault(); setError(''); try { const data = await api('/api/admin/login', { method: 'POST', body: JSON.stringify({ email, password }) }); sessionStorage.setItem('adminToken', data.token); setToken(data.token); await reload() } catch (err) { setError(err.message) } }
  const logout = () => { sessionStorage.removeItem('adminToken'); setToken(''); setBlocks([]) }
  const mutate = async (path, method, body) => { try { await auth(path, method, body); await reload(); setError('') } catch (e) { setError(e.message) } }

  if (!token) return <div className="admin-login-page"><a href="/" className="back-home">← Back to campus guide</a><form className="login-card" onSubmit={login}><div className="login-mark"><FiShield /></div><div className="overline">BMSIT&amp;M · ADMINISTRATION</div><h1>Welcome back.</h1><p>Sign in with your administrator credentials to manage campus locations.</p><label>Email address<input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="admin@bmsit.in" /></label><label>Password<input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Your password" /></label>{error && <div className="admin-error">{error}</div>}<button className="primary-button">Sign in <FiArrowUpRight /></button><small className="security-note"><FiShield /> Protected admin access · visitors don’t need an account</small></form></div>

  const block = blocks[active]
  return <div className="dashboard"><aside className="dash-sidebar"><a className="brand" href="/"><span className="brand-mark">B</span><span>BMSIT<span className="brand-light">&amp;M</span><small>ADMIN CONSOLE</small></span></a><div className="side-label">MANAGE CAMPUS</div>{blocks.map((b, i) => <button className={`side-block ${active === i ? 'selected' : ''}`} key={b.common_name} onClick={() => { setActive(i); setRoomEdit(null) }}><FiLayers />{b.common_name}</button>)}<button className="side-add" onClick={() => setNewBlock(true)}><FiPlus /> Add a block</button><div className="side-bottom"><span className="admin-avatar">{email?.[0]?.toUpperCase() || 'A'}</span><span><strong>{email}</strong><small>Administrator</small></span><button onClick={logout} title="Sign out"><FiLogOut /></button></div></aside>
    <main className="dash-main"><header className="dash-header"><div><a href="/" className="dashboard-back">← Campus guide</a><h1>Campus directory</h1><p>Manage blocks, rooms and floor details.</p></div><button className="primary-button" onClick={() => setNewRoom(true)} disabled={!block}><FiPlus /> Add room</button></header>{error && <div className="admin-error inline-error">{error}</div>}
      {block ? <><div className="block-edit-panel"><div><span className="overline">BLOCK DETAILS</span><h2>{block.common_name}</h2><p>{block.notes || 'Add a short description for this block.'}</p></div><div className="edit-actions"><button onClick={() => setEditingBlock(true)}><FiEdit2 /> Edit details</button><button className="delete-action" onClick={() => { if (confirm(`Remove ${block.common_name} and all its rooms?`)) mutate(`/api/admin/blocks/${active}`, 'DELETE').then(() => setActive(Math.max(0, active - 1))) }}><FiTrash2 /> Remove block</button></div></div>
      <div className="rooms-header"><div><h2>Rooms &amp; places</h2><p>{Object.values(block.floors || {}).reduce((n, floor) => n + floor.length, 0)} entries · grouped by floor</p></div></div>
      {Object.entries(block.floors || {}).map(([floor, rooms]) => <section className="floor-group" key={floor}><div className="floor-heading"><FiLayers /><h3>{floor.replaceAll('_', ' ').replace(/ Floor$/, ' floor')}</h3><span>{rooms.length} places</span></div><div className="room-table">{rooms.map((room, i) => <div className="room-row" key={`${room.room_number}-${i}`}>{roomEdit?.floor === floor && roomEdit?.index === i ? <RoomForm initial={room} onCancel={() => setRoomEdit(null)} onSave={(values) => { mutate(`/api/admin/blocks/${active}/rooms/${encodeURIComponent(floor)}/${i}`, 'PATCH', values); setRoomEdit(null) }} /> : <><span className="room-number">{room.room_number}</span><span className="room-name">{room.name_or_function}</span><button aria-label={`Edit ${room.room_number}`} onClick={() => setRoomEdit({ floor, index: i })}><FiEdit2 /></button><button className="delete-icon" aria-label={`Remove ${room.room_number}`} onClick={() => { if (confirm(`Remove room ${room.room_number}?`)) mutate(`/api/admin/blocks/${active}/rooms/${encodeURIComponent(floor)}/${i}`, 'DELETE') }}><FiTrash2 /></button></>}</div>)}</div></section>)}
      </> : <div className="empty-admin">No campus blocks loaded. Check the API connection.</div>}
    </main>
    {(newRoom || newBlock || editingBlock) && <div className="modal-backdrop" onClick={() => { setNewRoom(false); setNewBlock(false); setEditingBlock(false) }}><div className="modal-card" onClick={(e) => e.stopPropagation()}><button className="modal-close" onClick={() => { setNewRoom(false); setNewBlock(false); setEditingBlock(false) }}><FiX /></button><div className="overline">CAMPUS DIRECTORY</div><h2>{newBlock ? 'Add a campus block' : editingBlock ? 'Edit block details' : 'Add a room or place'}</h2>{(newBlock || editingBlock) ? <BlockForm initial={editingBlock ? block : {}} onCancel={() => { setNewBlock(false); setEditingBlock(false) }} onSave={(values) => { if (newBlock) mutate('/api/admin/blocks', 'POST', { ...values, floors: { Ground_Floor: [] } }); else mutate(`/api/admin/blocks/${active}`, 'PATCH', values); setNewBlock(false); setEditingBlock(false) }} /> : <RoomForm onCancel={() => setNewRoom(false)} onSave={(values) => { mutate(`/api/admin/blocks/${active}/rooms`, 'POST', values); setNewRoom(false) }} />}</div></div>}
  </div>
}

function RoomForm({ initial = {}, isBlock = false, onSave, onCancel }) {
  const [values, setValues] = useState({ room_number: initial.room_number || '', name_or_function: initial.name_or_function || '', floor: 'Ground_Floor', ...initial })
  const set = (key) => (e) => setValues({ ...values, [key]: e.target.value })
  return <form className="room-form" onSubmit={(e) => { e.preventDefault(); onSave(values) }}>{isBlock ? <input autoFocus required placeholder="Block name" value={values.name || ''} onChange={set('name')} /> : <><input autoFocus required placeholder="Room no. e.g. A-205" value={values.room_number} onChange={set('room_number')} /><input required placeholder="Room name or function" value={values.name_or_function} onChange={set('name_or_function')} /><input required placeholder="Floor e.g. 2nd_Floor" value={values.floor} onChange={set('floor')} /></>}<button type="submit" className="save-icon"><FiCheck /></button><button type="button" className="cancel-icon" onClick={onCancel}><FiX /></button></form>
}

function BlockForm({ initial = {}, onSave, onCancel }) {
  const [values, setValues] = useState({ common_name: initial.common_name || '', official_other_names: (initial.official_other_names || []).join(', '), room_prefix: initial.room_prefix || '', notes: initial.notes || '', latitude: initial.latitude ?? '', longitude: initial.longitude ?? '', coordinates_verified: Boolean(initial.coordinates_verified) })
  const [locationError, setLocationError] = useState('')
  const set = (key) => (e) => setValues({ ...values, [key]: e.target.value })
  const captureGps = () => {
    if (!navigator.geolocation) return setLocationError('GPS is not available in this browser.')
    navigator.geolocation.getCurrentPosition(({ coords }) => { setValues((current) => ({ ...current, latitude: coords.latitude.toFixed(6), longitude: coords.longitude.toFixed(6) })); setLocationError('') }, () => setLocationError('Allow location access and try again.'), { enableHighAccuracy: true, timeout: 12000 })
  }
  return <form className="block-form" onSubmit={(e) => { e.preventDefault(); onSave({ ...values, latitude: Number(values.latitude), longitude: Number(values.longitude), official_other_names: values.official_other_names.split(',').map((name) => name.trim()).filter(Boolean) }) }}><label>Block name<input autoFocus required value={values.common_name} onChange={set('common_name')} placeholder="e.g. Engineering Block" /></label><label>Other names<input value={values.official_other_names} onChange={set('official_other_names')} placeholder="Comma-separated names" /></label><label>Room prefix<input value={values.room_prefix} onChange={set('room_prefix')} placeholder="e.g. A-, LB-" /></label><div className="coordinate-fields"><label>Latitude<input type="number" step="any" min="-90" max="90" required value={values.latitude} onChange={set('latitude')} placeholder="13.13350" /></label><label>Longitude<input type="number" step="any" min="-180" max="180" required value={values.longitude} onChange={set('longitude')} placeholder="77.56850" /></label></div><button type="button" className="gps-pin-button" onClick={captureGps}><FiMapPin /> Use my current GPS position</button><small className="coordinate-help">Enter the block entrance or centre coordinates. Seed pins are approximate; verify these on site.{locationError && <span className="location-error"> {locationError}</span>}</small><label>Notes<textarea rows="3" value={values.notes} onChange={set('notes')} placeholder="What is this block known for?" /></label><label className="coordinate-check"><input type="checkbox" checked={values.coordinates_verified} onChange={(e) => setValues({ ...values, coordinates_verified: e.target.checked })} /> I verified this pin on the map</label><div className="block-form-actions"><button type="button" className="cancel-modal" onClick={onCancel}>Cancel</button><button className="primary-button"><FiCheck /> Save block</button></div></form>
}

export default function App() { return window.location.pathname.startsWith('/admin') ? <Admin /> : <Landing /> }
