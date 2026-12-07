// Fallback campus pins keep each block independently selectable if an older API
// response omits coordinates. These are approximate until verified on site.
const pins = [
  { names: ['Lab Block', 'Sir C.V. Raman Block', 'Research & Innovation Block'], point: [13.13443, 77.56809], verified: true },
  { names: ['Academic Block', 'Sir M. Visvesvaraya Block', 'Sir M.V. Block', 'Block I', 'Main Block'], point: [13.13344, 77.567352], verified: true },
  { names: ['BSN Block', 'B.S. Narayan Block', 'Block II'], point: [13.13397, 77.56806], verified: true },
  { names: ['Architecture Block', 'BMS School of Architecture (BMSSA)'], point: [13.1325, 77.56839], verified: true },
]

const normalize = (value = '') => value.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim()
const pinByName = new Map(pins.flatMap(({ names, point, verified }) => names.map((name) => [normalize(name), { point, verified }])))

export function resolveBlockPin(destination, blocks = []) {
  if (!destination) return null
  const blockName = destination.block || destination.common_name
  const block = blocks.find((item) => normalize(item.common_name) === normalize(blockName))
  const latitude = Number(block?.latitude ?? destination.latitude)
  const longitude = Number(block?.longitude ?? destination.longitude)
  const valid = Number.isFinite(latitude) && latitude >= -90 && latitude <= 90 && Number.isFinite(longitude) && longitude >= -180 && longitude <= 180
  const repeated = valid && blocks.filter((item) => Number(item.latitude) === latitude && Number(item.longitude) === longitude).length > 1
  const fallback = pinByName.get(normalize(blockName))
  const verified = destination.coordinates_verified === true || block?.coordinates_verified === true
  if (valid && !repeated && verified) return { point: [latitude, longitude], approximate: false }
  if (fallback) return { point: fallback.point, approximate: !fallback.verified }
  return valid ? { point: [latitude, longitude], approximate: !verified } : null
}
