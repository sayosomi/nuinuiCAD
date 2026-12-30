import type { ExecutionTransport, WorkerReply } from './contracts.ts'

const MAX_RESULT_CHARS = 2 * 1024 * 1024
const MAX_WASM_BYTES = 16 * 1024 * 1024
const MAX_INPUT_CHARS = 512 * 1024
const MAX_BUNDLE_CHARS = 8 * 1024 * 1024
const FRAME_BOOTSTRAP = `
addEventListener('message', function receive(event) {
  if (event.source !== parent || event.ports.length !== 1) return;
  removeEventListener('message', receive);
  const host = event.ports[0];
  let worker, url, channel, finished = false;
  function finish(reply) {
    if (finished) return;
    finished = true;
    host.postMessage(reply);
    if (worker) worker.terminate();
    if (channel) channel.port1.close();
    if (url) URL.revokeObjectURL(url);
    host.close();
  }
  try {
    const { bundle, wasm, exportName, input, maxResultChars } = event.data;
    url = URL.createObjectURL(new Blob([bundle], { type: 'text/javascript' }));
    worker = new Worker(url); // classic bundle of native TS/ES modules
    channel = new MessageChannel();
    // Ignore normal global worker messages; only the one private relay port
    // can return the data for this run. There are no host command handlers.
    channel.port1.onmessage = message => finish(message.data);
    worker.onerror = () => finish({ status: 'error', diagnostic: 'Isolated Worker failed to start or run' });
    worker.postMessage({ wasm, exportName, input, maxResultChars }, [channel.port2]);
  } catch (error) {
    finish({ status: 'error', diagnostic: String(error instanceof Error ? error.message : error) });
  }
});
`

function frameDocument(): string {
  const nonce = [...crypto.getRandomValues(new Uint8Array(16))].map(n => n.toString(16).padStart(2, '0')).join('')
  // Opaque-origin document, without allow-same-origin, network, navigation,
  // form, download or parent DOM access. Blob Worker inherits this policy.
  // This is not an isolation claim for arbitrary Node or VS Code hosts.
  const csp = "default-src 'none'; script-src 'nonce-" + nonce + "' blob: 'wasm-unsafe-eval'; worker-src blob:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'"
  return '<!doctype html><meta http-equiv="Content-Security-Policy" content="' + csp + '">'
    + '<script nonce="' + nonce + '">' + FRAME_BOOTSTRAP + '</script>'
}

export class BrowserWorkerTransport implements ExecutionTransport {
  private frame: HTMLIFrameElement | undefined
  private port: MessagePort | undefined
  private pendingPort: MessagePort | undefined
  private settle: ((reply: WorkerReply) => void) | undefined
  private started = false
  private requests = 0
  private responses = 0

  get traffic(): Readonly<{ requests: number; responses: number }> {
    return { requests: this.requests, responses: this.responses }
  }

  constructor(private readonly owner: Document) {}

  run(bundle: string, wasm: Uint8Array, exportName: string, input: unknown): Promise<WorkerReply> {
    if (this.started) return Promise.resolve({ status: 'error', diagnostic: 'Isolation session already used' })
    this.started = true
    if (!bundle || bundle.length > MAX_BUNDLE_CHARS) return Promise.resolve({ status: 'error', diagnostic: 'Worker bundle exceeds development limit' })
    if (wasm.byteLength === 0 || wasm.byteLength > MAX_WASM_BYTES) {
      return Promise.resolve({ status: 'error', diagnostic: 'WASM artifact size is invalid' })
    }
    let inputJson: string | undefined
    try { inputJson = JSON.stringify(input) } catch { /* rejected below */ }
    if (typeof inputJson !== 'string' || inputJson.length > MAX_INPUT_CHARS) {
      return Promise.resolve({ status: 'error', diagnostic: 'Input is not bounded JSON data' })
    }
    return new Promise<WorkerReply>(resolve => {
      this.settle = resolve
      const frame = this.owner.createElement('iframe')
      this.frame = frame
      frame.hidden = true
      frame.setAttribute('sandbox', 'allow-scripts')
      frame.referrerPolicy = 'no-referrer'
      const channel = new MessageChannel()
      this.port = channel.port1
      this.pendingPort = channel.port2
      channel.port1.onmessage = event => {
        this.responses++
        const message: unknown = event.data
        if (message && typeof message === 'object' && 'status' in message) {
          if (message.status === 'success' && 'json' in message
            && typeof message.json === 'string' && message.json.length <= MAX_RESULT_CHARS) {
            try {
              const value: unknown = JSON.parse(message.json)
              this.finish({ status: 'success', value })
              return
            } catch { /* reject malformed result */ }
          }
          if (message.status === 'error' && 'diagnostic' in message && typeof message.diagnostic === 'string') {
            this.finish({ status: 'error', diagnostic: message.diagnostic.slice(0, 4096) })
            return
          }
        }
        this.finish({ status: 'error', diagnostic: 'Invalid isolated Worker response' })
      }
      frame.onload = () => {
        if (this.frame !== frame) return
        frame.onload = null
        try {
          if (!frame.contentWindow) throw new Error('Sandbox frame did not initialize')
          this.requests++
          frame.contentWindow.postMessage({ bundle, wasm, exportName, input: JSON.parse(inputJson),
            maxResultChars: MAX_RESULT_CHARS }, '*', [channel.port2])
          this.pendingPort = undefined
        } catch (error) {
          channel.port2.close()
          this.finish({ status: 'error', diagnostic: String(error instanceof Error ? error.message : error) })
        }
      }
      try {
        frame.srcdoc = frameDocument()
        if (!this.owner.body) throw new Error('Execution host does not have a document body')
        this.owner.body.appendChild(frame)
      } catch (error) {
        channel.port2.close()
        this.finish({ status: 'error', diagnostic: String(error instanceof Error ? error.message : error) })
      }
    })
  }

  dispose(): void {
    // Removing the isolated frame tears down its Worker. No execution falls
    // back to a less-restricted host on timeout, cancellation or startup error.
    this.finish({ status: 'error', diagnostic: 'Isolation session disposed' })
  }

  private finish(reply: WorkerReply) {
    const settle = this.settle
    this.settle = undefined
    this.port?.close()
    this.port = undefined
    this.pendingPort?.close()
    this.pendingPort = undefined
    this.frame?.remove()
    this.frame = undefined
    settle?.(reply)
  }
}
