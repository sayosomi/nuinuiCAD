// Publication receipts only. Never request a value or evaluate a selector here.
export class ActualReads {
  readonly inputs = new Map<string, Set<string>>();
  private readonly current = new Map<string, string>();
  private next = 0;
  owner?: string;

  frame() { return ++this.next; }

  read(endpoint: string) {
    if (!this.owner) return;
    const inputs = this.inputs.get(this.owner) ?? new Set<string>();
    inputs.add(this.current.get(endpoint) ?? endpoint);
    this.inputs.set(this.owner, inputs);
  }

  within<T>(owner: string | undefined, evaluate: () => T): T {
    const previous = this.owner;
    this.owner = owner;
    try { return evaluate(); }
    finally { this.owner = previous; }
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

  local<T>(binding: string, evaluate: () => T): T {
    const endpoint = `local:${this.frame()}`;
    const result = this.within(endpoint, evaluate);
    this.current.set(`binding:${binding}`, endpoint);
    return result;
  }
}
