// Development-only marshalling of the version 1 Rust geometry boundary.
type GeometryExports = {
  memory: WebAssembly.Memory
  nui_geometry_prepare(length: number): number
  nui_geometry_run(): number
  nui_geometry_result_len(): number
  nui_geometry_reset(): void
}

let binding: GeometryExports | undefined
const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })

export function initializeGeometryWasm(module: WebAssembly.Module): void {
  if (binding) throw new Error('Geometry WASM is already initialized')
  if (WebAssembly.Module.imports(module).length !== 0) {
    throw new Error('Expected a geometry WASM module without host imports')
  }
  const exports = new WebAssembly.Instance(module, {}).exports
  if (!(exports.memory instanceof WebAssembly.Memory)
    || typeof exports.nui_geometry_prepare !== 'function'
    || typeof exports.nui_geometry_run !== 'function'
    || typeof exports.nui_geometry_result_len !== 'function'
    || typeof exports.nui_geometry_reset !== 'function') {
    throw new Error('Incompatible geometry WASM exports')
  }
  binding = {
    memory: exports.memory,
    nui_geometry_prepare: exports.nui_geometry_prepare as GeometryExports['nui_geometry_prepare'],
    nui_geometry_run: exports.nui_geometry_run as GeometryExports['nui_geometry_run'],
    nui_geometry_result_len: exports.nui_geometry_result_len as GeometryExports['nui_geometry_result_len'],
    nui_geometry_reset: exports.nui_geometry_reset as GeometryExports['nui_geometry_reset'],
  }
}

export function requireGeometryWasm(): GeometryExports {
  if (!binding) throw new Error('Geometry WASM has not been initialized')
  return binding
}

export function objectRecord(value: unknown, required: readonly string[], optional: readonly string[] = []): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new TypeError('Expected a named object')
  }
  const record = value as Record<string, unknown>
  // Named argument roles are own string keys, including non-enumerable ones.
  // Preserve structural point inputs carrying SDK-private symbol brands.
  for (const key of Object.getOwnPropertyNames(record)) {
    if (!required.includes(key) && !optional.includes(key)) throw new TypeError('Unknown argument: ' + key)
  }
  for (const key of required) {
    if (!Object.hasOwn(record, key)) throw new TypeError('Missing argument: ' + key)
  }
  return record
}

export function finite(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(label + ' must be a finite number')
  }
  return value
}

export function construct(op: string, args: object): unknown {
  const wasm = requireGeometryWasm()
  // JSON numeric deserialization on the native boundary can round a
  // shortest decimal by an ULP. Carry exact finite binary64 inputs as
  // decimal strings; Rust parses these without changing legacy parsing.
  const geometry = JSON.stringify({ op, ...args },(_key,value:unknown)=>{
    if(typeof value!=='number')return value
    if(!Number.isFinite(value))throw new TypeError('Geometry requires finite numeric values')
    return Object.is(value,-0)?'-0':value.toString()
  })
  const request=encoder.encode('{"version":1,"geometry":'+geometry+'}')
  try {
    const input = wasm.nui_geometry_prepare(request.byteLength) >>> 0
    if (!input) throw new Error('Geometry WASM rejected the request size')
    new Uint8Array(wasm.memory.buffer, input, request.byteLength).set(request)
    const output = wasm.nui_geometry_run() >>> 0
    const length = wasm.nui_geometry_result_len() >>> 0
    if (!output || !length) throw new Error('Geometry WASM failed to return a response')
    // Run can grow memory. Obtain a fresh view, decode into owned JS values,
    // and never let a borrowed WASM pointer escape.
    const response: unknown = JSON.parse(decoder.decode(new Uint8Array(wasm.memory.buffer, output, length)))
    if (typeof response !== 'object' || response === null || !('ok' in response)) {
      throw new Error('Invalid geometry WASM response')
    }
    if (response.ok === false) {
      throw new Error('Geometry: ' + ('error' in response ? String(response.error) : 'construction failed'))
    }
    if (response.ok !== true || !('geometry' in response)) throw new Error('Invalid geometry WASM result')
    return response.geometry
  } finally {
    wasm.nui_geometry_reset()
  }
}
