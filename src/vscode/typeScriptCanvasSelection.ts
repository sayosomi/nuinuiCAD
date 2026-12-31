import type { LogicalRange } from './typeScriptCanvasBelonging'
import type { CanvasDrawingBounds } from '../geometry/canvasDrawingBounds'
import { canvasBodyKeys } from '../../packages/pattern-runtime/src/canvas-geometry'
import type { CanvasGeometry } from '@nuinuicad/sdk/development'
import type { CanvasNavigationSelection } from '../../packages/pattern-runtime/src/canvas-navigation'
import { toggleOrderedSelectionMember, updateOrderedSelectionMembers, type OrderedSelectionUpdateMode } from '../model/documentSelection'

type Paths = CanvasNavigationSelection['paths']
const key = (path: readonly string[]) => JSON.stringify(path)

// Only a real navigation result carries a Source target. The primary paint
// identity of a rectangle does not confer single-output command authority.
export function canvasSelection(value: Paths | CanvasNavigationSelection = [], primary?:string, range?:LogicalRange & {path:readonly string[];bounds:CanvasDrawingBounds}) {
  const navigation = 'target' in value ? value : undefined
  const paths = 'target' in value ? value.paths : value
  const ids = new Set(paths.map(key))
  const single = !range && paths.length === 1 ? key(paths[0]!) : null
  return { paths, ids, range, single, navigation, primary: primary!==undefined&&ids.has(primary)?primary:navigation?single:ids.values().next().value??null }
}

export function rectangleSelection(
  prior: ReturnType<typeof canvasSelection>,
  visible: ReadonlyMap<string, readonly string[]>,
  members: readonly string[],
  mode: OrderedSelectionUpdateMode
) {
  const hits = new Set(members)
  const requested = [...visible].filter(([id]) => hits.has(id)).map(([, path]) => path)
  const previous = prior.paths.filter(path => visible.has(key(path)))
  const paths = updateOrderedSelectionMembers(previous, requested, mode, key)
  if (mode !== 'replace' && paths.length === prior.paths.length &&
      paths.every((path, index) => path === prior.paths[index])) return prior
  return canvasSelection(paths,mode!=='replace'&&prior.primary?prior.primary:undefined)
}

// Rectangle selection owns drawn bodies, not the synthetic endpoint/center
// projections of a body that is already rendered. The CanvasGeometry path is
// an actual structural output path, not a dotted caption or coordinate. An
// independently returned/aliased point remains a body even at the same position.
export function rectangleBodyPaths(geometry: readonly CanvasGeometry[], visible: ReadonlyMap<string, readonly string[]>) {
  const bodies=canvasBodyKeys(geometry)
  return new Map([...visible].filter(([id])=>bodies.has(id)))
}

/** Apply exact ordinary single-body selection and preserve the last member.
 * Keep primary paint identity distinct from single-output command authority.
 * A modified empty click retains the entire previous selection subject. */
export function clickSelection(prior: ReturnType<typeof canvasSelection>, path: readonly string[] | null, mode: OrderedSelectionUpdateMode, visible?:ReadonlySet<string>) {
  if(mode==='replace')return canvasSelection(path?[path]:[])
  if(!path)return prior
  const previous=visible?prior.paths.filter(p=>visible.has(key(p))):prior.paths
  if(mode==='toggle'){
    const {members,primary}=toggleOrderedSelectionMember(previous,path,key)
    return canvasSelection(members,primary)
  }
  return canvasSelection(updateOrderedSelectionMembers(previous,[path],'add',key),key(path))
}
