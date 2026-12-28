export function makeRows(length = 96) {
  let seed = 188
  const next = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 2 ** 29 - 4
  }
  const seeded = Array.from({ length }, next)
  const zero = new Array(length).fill(0)
  const negzero = Array.from({ length }, (_, i) => (i % 2 === 0 ? -0 : 0))
  const edge = Array.from({ length }, (_, i) => [0, -0, 1, -1, 0.5, NaN, Infinity, -Infinity][i % 8])
  const tiny = Array.from({ length }, (_, i) => (i % 3 === 0 ? 1e-9 : i % 3 === 1 ? -1e-9 : 1e-12))
  return [
    { name: 'seed', v: seeded },
    { name: 'zero', v: zero },
    { name: 'negzero', v: negzero },
    { name: 'edge', v: edge },
    { name: 'tiny', v: tiny },
  ]
}
