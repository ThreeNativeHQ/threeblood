import {budget} from './reference/gpu.mjs'
import {withTwoPassCube} from './render.mjs'

await withTwoPassCube(cwd=>budget(cwd,2))
