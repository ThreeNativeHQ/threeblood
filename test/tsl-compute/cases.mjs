// The rows of cases.blood in r188 TSL. Both files have the same names, order and code.
export function cases(T, data) {
  const { Fn, vec4, uint, instanceIndex, instancedArray, atomicAdd } = T

  // A storage buffer step: every particle moves by its velocity, then gravity changes the velocity.
  const particleStep = () => {
    const positions = instancedArray(64, 'vec4')
    const velocities = instancedArray(64, 'vec4')
    const compute = Fn(() => {
      const i = instanceIndex
      const p = positions.element(i)
      const v = velocities.element(i)
      p.assign(p.add(v))
      v.assign(v.add(vec4(0, -0.01, 0, 0)))
    })().compute(64, [64])
    return { buffers: [{ node: positions, type: 'vec4' }, { node: velocities, type: 'vec4' }], compute }
  }

  // Every invocation counts one.
  const atomicCounter = () => {
    const counter = instancedArray(1, 'uint').toAtomic()
    const compute = Fn(() => { atomicAdd(counter.element(0), 1) })().compute(64, [64])
    return { buffers: [{ node: counter, type: 'uint' }], compute }
  }

  return { particleStep, atomicCounter }
}
