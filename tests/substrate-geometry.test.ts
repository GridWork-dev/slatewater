import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { createSubstrateGeometry } from '../src/rendering/Substrate'

const COLUMNS = 5
const ROWS = 4

describe('substrate geometry', () => {
  it('faces the top up and every side wall out of the tank', () => {
    const geometry = createSubstrateGeometry(COLUMNS, ROWS, 0.6, 0.3)
    const positions = geometry.getAttribute('position')
    const index = geometry.getIndex()!
    // The component lifts the grid; the wall bottoms stay at zero.
    for (let i = 0; i < COLUMNS * ROWS; i++) positions.setY(i, 0.05)

    const corner = (i: number) => new Vector3().fromBufferAttribute(positions, index.getX(i))
    let walls = 0
    for (let i = 0; i < index.count; i += 3) {
      const [a, b, c] = [corner(i), corner(i + 1), corner(i + 2)]
      const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize()
      if (Math.abs(normal.y) > 0.5) {
        expect(normal.y).toBeGreaterThan(0.99)
        continue
      }
      const center = a.clone().add(b).add(c).divideScalar(3)
      expect(normal.dot(center)).toBeGreaterThan(0)
      walls++
    }
    expect(walls).toBe(2 * 2 * (COLUMNS - 1 + ROWS - 1))
  })
})
