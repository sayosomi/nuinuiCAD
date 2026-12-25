import { transformationStageKey } from "@nuinuicad/nui-language";

// Publication receipts only. Never request a value or evaluate a selector here.
export class ActualReads {
  readonly inputs = new Map<string, Set<string>>();
  private readonly current = new Map<string, string>();
  private readonly captured = new Map<string, Map<string, string>>();
  private readonly contexts = new WeakMap<object, Map<string, string>>();
  readonly geometryCarryOwners = new Set<string>();
  private next = 0;
  owner?: string;

  // The construction and its selected publication can fail independently.
  stage(id: string, path?: readonly string[]) {
    this.read(`element:${id}`);
    this.read(ActualReads.stageEndpoint(id, path));
  }

  static stageEndpoint(id: string, path?: readonly string[]) {
    return `geometry-stage:${transformationStageKey(id, undefined, path?.length ? path : ["final"])}`;
  }

  frame() { return ++this.next; }

  frameInput(endpoint: string) {
    const current = this.current.get(endpoint);
    return current?.startsWith("local:") ? current : this.carryInput(endpoint);
  }

  carryInput(endpoint: string) {
    const value = this.current.get(endpoint);
    return value?.startsWith("carry:") ? value : endpoint;
  }

  // Inline geometry reuses occurrence storage. Keep its latest execution
  // visible for publication while earlier readers retain their own endpoint.
  carryGeometry(key: string) {
    if (!this.owner) return;
    this.current.set(key, this.owner);
    this.inputs.set(key, new Set([this.owner]));
  }

  carry<T>(binding: string, pending: Map<string, string>, evaluate: () => T): T {
    const endpoint = `carry:${this.frame()}`;
    const value = this.within(endpoint, evaluate);
    pending.set(`binding:${binding}`, endpoint);
    return value;
  }

  // Keep the incoming snapshot through every simultaneous next evaluation.
  commitCarries(pending: Map<string, string>) {
    for (const [binding, endpoint] of pending) {
      this.current.set(binding, endpoint);
      this.inputs.set(binding, new Set([endpoint]));
    }
  }

  // Capturing a collection freezes its locals without reading unused members.
  captureBindings(ids: Iterable<string>) {
    if (!this.owner) return;
    const bindings = this.captured.get(this.owner) ?? new Map<string, string>();
    for (const id of ids) {
      const endpoint = this.current.get(`binding:${id}`);
      if (endpoint && !bindings.has(id)) bindings.set(id, endpoint);
    }
    if (bindings.size) this.captured.set(this.owner, bindings);
  }

  forwardCollection(id: string) {
    this.read(`binding:${id}`);
    const bindings = this.captured.get(this.carryInput(`binding:${id}`));
    if (this.owner && bindings) this.captured.set(this.owner, new Map(bindings));
  }

  collectionContext(id: string, local: object, merged: object) {
    const bindings = this.captured.get(this.carryInput(`binding:${id}`)) ?? this.contexts.get(local);
    if (bindings) this.contexts.set(merged, bindings);
  }

  readMember(local: object, id: string) {
    this.read(this.contexts.get(local)?.get(id) ?? `binding:${id}`);
  }

  read(endpoint: string) {
    if (!this.owner) return;
    const inputs = this.inputs.get(this.owner) ?? new Set<string>();
    const input = this.current.get(endpoint) ?? endpoint;
    if (input !== this.owner) inputs.add(input);
    this.inputs.set(this.owner, inputs);
  }

  within<T>(owner: string | undefined, evaluate: () => T): T {
    const previous = this.owner;
    this.owner = owner;
    try { return evaluate(); }
    finally { this.owner = previous; }
  }

  // A generated export belongs to the call in this frame, even when its
  // own initializer succeeded before another demanded member failed.
  linkLocalToCall(binding: string, call: string) {
    const endpoint = this.current.get(`binding:${binding}`);
    if (endpoint?.startsWith("local:")) this.within(endpoint, () => this.read(`element:${call}`));
  }

  // Ordered history retains the last execution of each local declaration.
  // Filter that occurrence without making the template a reverse edge.
  withdrawn(binding: string, unavailable: ReadonlySet<string>) {
    const endpoint = this.current.get(`binding:${binding}`);
    return endpoint !== undefined && endpoint.startsWith("local:") && unavailable.has(endpoint);
  }

  version<T>(binding: string, version: string, evaluate: () => T): T {
    const endpoint = `version:${version}`;
    // The initializer may read the previous value. Publish only on completion.
    const result = this.within(endpoint, evaluate);
    this.current.set(`binding:${binding}`, endpoint);
    this.inputs.set(`binding:${binding}`, new Set([endpoint]));
    return result;
  }

  member<T>(pending: Map<string, string>, binding: string, evaluate: () => T): T {
    const endpoint = `local:${this.frame()}`;
    pending.set(`binding:${binding}`, endpoint);
    return this.within(endpoint, evaluate);
  }

  bindMembers(pending?: Map<string, string>) {
    if (pending) for (const [binding, endpoint] of pending) this.current.set(binding, endpoint);
  }

  local<T>(binding: string, evaluate: () => T): T {
    const endpoint = `local:${this.frame()}`;
    const result = this.within(endpoint, evaluate);
    this.current.set(`binding:${binding}`, endpoint);
    return result;
  }
}
