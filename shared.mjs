export const CENTER = [9.9782, 76.2823]
export const DEPOT = [9.972, 76.27855]
export const categories = {
  Roads: { color: '#ee793d', department: 'Public Works', rate: 1600, unit: 'm²' },
  Waste: { color: '#0a976f', department: 'Sanitation', rate: 750, unit: 'load' },
  Lighting: { color: '#8960cf', department: 'Electrical', rate: 1200, unit: 'light' },
  Drainage: { color: '#347ed4', department: 'Drainage', rate: 650, unit: 'metre' },
  Water: { color: '#009db4', department: 'Water Supply', rate: 900, unit: 'metre' },
  Other: { color: '#64748b', department: 'General Services', rate: 500, unit: 'hour' },
}
export const statuses = ['Reported', 'In progress', 'In review', 'Resolved']
export const impacts = { Minor: 15, Moderate: 35, Major: 60 }
export const contexts = { 'Local street': 0, 'Busy road': 10, 'Near a school or hospital': 20 }
export const PRIORITY_RADIUS = 200
export const MAX_ISSUES = 12
export function clipTime(seconds) {
  const tenths = Math.floor(seconds * 10 + 0.00001)
  return (
    '0:' +
    String(Math.floor(tenths / 10)).padStart(2, '0') +
    (tenths % 10 ? '.' + (tenths % 10) : '')
  )
}
export const reportTitles = {
  Roads: 'Road or pavement damage',
  Waste: 'Waste on the street',
  Lighting: 'Street lighting issue',
  Drainage: 'Drainage problem',
  Water: 'Water supply issue',
  Other: 'Community issue for review',
}
export function facilityName(site) {
  return (
    site?.name?.replace(/\bHigh Shool\b/g, 'High School') ||
    (site ? site.kind[0].toUpperCase() + site.kind.slice(1) : '')
  )
}
export function urgency(report) {
  const protectedPlace = report.site || report.context === 'Near a school or hospital'
  const factors = {
    Impact: impacts[report.impact],
    Location: protectedPlace ? Math.max(20, 65 - impacts[report.impact]) : contexts[report.context],
    Votes: Math.min(10, report.votes * 2),
    'Days open': Math.min(
      10,
      Math.max(0, Math.floor(((report.closed || Date.now()) - report.created) / 86400000)),
    ),
  }
  const score = Object.values(factors).reduce((a, b) => a + b, 0)
  return { factors, score, label: score >= 65 ? 'High' : score >= 35 ? 'Medium' : 'Low' }
}
export function distance([lat, lng], [lat2, lng2]) {
  const rad = Math.PI / 180
  const a =
    Math.sin(((lat2 - lat) * rad) / 2) ** 2 +
    Math.cos(lat * rad) * Math.cos(lat2 * rad) * Math.sin(((lng2 - lng) * rad) / 2) ** 2
  return 12742000 * Math.asin(Math.min(1, Math.sqrt(a)))
}
export function isPoint(p) {
  return (
    Array.isArray(p) &&
    p.length === 2 &&
    p.every(Number.isFinite) &&
    Math.abs(p[0]) <= 85.05112878 &&
    Math.abs(p[1]) <= 180
  )
}
export const point = (r) => [r.lat, r.lng]
export const code = (id) => 'CL-' + String(id).padStart(4, '0')
export const inQueue = (r) => r.status === 'Reported' || r.status === 'In progress'
export const cost = (r) => r.quantity * (r.rate ?? categories[r.category].rate)
export const nearby = (reports, coords, category) =>
  reports.filter(
    (r) => r.status !== 'Resolved' && category === r.category && distance(point(r), coords) <= 100,
  )

export function issueConflicts(issues, reports) {
  return issues.map(({ category, coords }, index) => {
    if (!coords) return []
    const matches = nearby(reports, coords, category).map((r) => code(r.id))
    for (const [i, issue] of issues.slice(0, index).entries()) {
      if (issue.category === category && issue.coords && distance(issue.coords, coords) <= 100)
        matches.push('Issue ' + (i + 1))
    }
    return matches
  })
}
