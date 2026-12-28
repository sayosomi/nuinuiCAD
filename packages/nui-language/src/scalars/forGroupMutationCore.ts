// Host-neutral statement-for execution primitive. The caller owns statement,
// binding, and value identities; this module owns only lexical iteration-frame
// lifetime and the immutable carry snapshot/commit boundary.

export type LoopExecutionValue<T> = ReadonlyMap<string, T>;

export type ForGroupExecutionPlan<Statement, T = unknown> = {
  loopScopeId: string;
  iterationBindingId: string;
  iterationValues: readonly number[];
  /** Optional values corresponding to iterationValues. Collection sources use
   * the numeric index for expansion but expose the immutable member value to
   * the source binding. */
  iterationValueOverrides?: readonly T[];
  /** Optional values for synthetic scalar bindings belonging to a record
   * collection member at each iteration index. */
  iterationRecordFieldOverrides?: readonly ReadonlyMap<string, T>[];
  readIterationRecordFields?: (index: number) => ReadonlyMap<string, T>;
  generatedStatements: readonly Statement[];
  /** Optional immutable carry commit performed after the complete body has
   * observed one iteration-start snapshot. */
  onIterationComplete?: (
    frame: ForGroupExecutionFrame<T>,
    context: Omit<ForGroupIterationContext<Statement>, "statement">
  ) => ForGroupExecutionRunOutcome | void;
};

export type ForGroupIterationContext<Statement> = {
  loopScopeId: string;
  iterationBindingId: string;
  iterationIndex: number;
  iterationValue: number;
  statement: Statement;
};

export type ForGroupExecutionFrame<T> = {
  readonly loopScopeId: string;
  readonly iterationBindingId: string;
  readonly iterationIndex: number;
  readonly iterationValue: number;
  read: (bindingId: string) => T | number | undefined;
  visibleBindings: () => ReadonlyMap<string, T | number>;
  retain: (required:ReadonlySet<string>,pending:ReadonlySet<string>)=>ForGroupExecutionFrame<T>;
  declareLocal: (bindingId: string, value: T) => void;
  commit: (bindingId: string, value: T) => void;
};

export type ForGroupExecutionEnvironment<T> = {
  run: <Statement>(
    plan: ForGroupExecutionPlan<Statement, T>,
    executeStatement: (
      frame: ForGroupExecutionFrame<T>,
      context: ForGroupIterationContext<Statement>
    ) => ForGroupExecutionRunOutcome | void
  ) => ForGroupExecutionRunOutcome;
  read: (bindingId: string) => T | number | undefined;
  /** Seeds loop-owned immutable carries before the first iteration. */
  seed: (bindingId: string, value: T) => void;
  finalValues: () => ReadonlyMap<string, T>;
};

type ActiveFrame<T> = {
  loopScopeId: string;
  iterationBindingId: string;
  iterationIndex: number;
  iterationValue: number;
  iterationValueOverride?: T;
  iterationRecordFieldOverride?: ReadonlyMap<string, T>;
  locals: Map<string, T>;
};

export class ForGroupExecutionError extends Error {}

/**
 * Existing forGroup expansion supplies this at a generated-statement boundary
 * when its compiled evaluation limit has been reached. The core propagates it
 * through all remaining statements, iterations, && nested runs.
 */
export type ForGroupExecutionRunOutcome = "completed" | "stopped";

/**
 * Creates one execution environment. Every iteration gets a fresh local frame;
 * carry state is changed only by the explicit post-snapshot commit callback.
 */
export const createForGroupExecutionEnvironment = <T>(initialSlots: LoopExecutionValue<T>): ForGroupExecutionEnvironment<T> => {
  const outerSlots = new Map(initialSlots);
  const frames: ActiveFrame<T>[] = [];

  const frameFor = (): ActiveFrame<T> => {
    const frame = frames.at(-1);
    if (!frame) throw new ForGroupExecutionError("statement-for execution requires an active iteration frame");
    return frame;
  };

  const read = (bindingId: string): T | number | undefined => {
    for (let index = frames.length - 1; index >= 0; index -= 1) {
      const frame = frames[index];
      if (bindingId === frame.iterationBindingId) return frame.iterationValueOverride ?? frame.iterationValue;
      if (frame.iterationRecordFieldOverride?.has(bindingId)) return frame.iterationRecordFieldOverride.get(bindingId);
      const local = frame.locals.get(bindingId);
      if (local !== undefined) return local;
    }
    return outerSlots.get(bindingId);
  };

  const visibleBindings = (): ReadonlyMap<string, T | number> => {
    const bindings = new Map<string, T | number>(outerSlots);
    for (const frame of frames) {
      bindings.set(frame.iterationBindingId, frame.iterationValueOverride ?? frame.iterationValue);
      for (const [bindingId, value] of frame.iterationRecordFieldOverride ?? []) {
        bindings.set(bindingId, value);
      }
      for (const [bindingId, value] of frame.locals) bindings.set(bindingId, value);
    }
    return bindings;
  };

  const seed = (bindingId: string, value: T): void => {
    outerSlots.set(bindingId, value);
  };

  const commit = (bindingId: string, value: T): void => {
    if (bindingId === frameFor().iterationBindingId) {
      throw new ForGroupExecutionError(`statement-for iteration binding ${bindingId} is read-only`);
    }
    outerSlots.set(bindingId, value);
  };

  const declareLocal = (bindingId: string, value: T): void => {
    const frame = frameFor();
    if (bindingId === frame.iterationBindingId || frame.locals.has(bindingId)) {
      throw new ForGroupExecutionError(`forGroup local binding ${bindingId} is already defined`);
    }
    frame.locals.set(bindingId, value);
  };

  const run: ForGroupExecutionEnvironment<T>["run"] = (plan, executeStatement) => {
    for (let iterationIndex = 0; iterationIndex < plan.iterationValues.length; iterationIndex += 1) {
      const iterationValue = plan.iterationValues[iterationIndex];
      const recordFields = plan.readIterationRecordFields?.(iterationIndex) ?? plan.iterationRecordFieldOverrides?.[iterationIndex];
      const active: ActiveFrame<T> = {
        loopScopeId: plan.loopScopeId,
        iterationBindingId: plan.iterationBindingId,
        iterationIndex,
        iterationValue,
        ...(plan.iterationValueOverrides?.[iterationIndex] !== undefined
          ? { iterationValueOverride: plan.iterationValueOverrides[iterationIndex] }
          : {}),
        ...(recordFields ? { iterationRecordFieldOverride: recordFields } : {}),
        locals: new Map()
      };
      frames.push(active);
      const makeFrame=():ForGroupExecutionFrame<T>=>{
        const frame:ForGroupExecutionFrame<T> = {
          loopScopeId:active.loopScopeId,iterationBindingId:active.iterationBindingId,
          iterationIndex:active.iterationIndex,iterationValue:active.iterationValue,
          read,visibleBindings,declareLocal,commit,
          retain:(required,pending)=>{
            if(frames.at(-1)!==active)throw new ForGroupExecutionError("Retained frame is not the actual active invocation");
            return retainForGroupExecutionFrame(frame,new Set([...required,...frames.map(frame=>frame.iterationBindingId)]),pending);
          }
        };
        return frame;
      };
      try {
        for (const statement of plan.generatedStatements) {
          const outcome = executeStatement(makeFrame(), {
            loopScopeId: active.loopScopeId,
            iterationBindingId: active.iterationBindingId,
            iterationIndex: active.iterationIndex,
            iterationValue: active.iterationValue,
            statement
          });
          if (outcome === "stopped") return "stopped";
        }
        const completion = plan.onIterationComplete?.(makeFrame(), {
          loopScopeId: active.loopScopeId,
          iterationBindingId: active.iterationBindingId,
          iterationIndex: active.iterationIndex,
          iterationValue: active.iterationValue
        });
        if (completion === "stopped") return "stopped";
      } finally {
        // Exactly Task 33's frame-lifetime rule: locals disappear at the
        // explicit frame boundary, including when a body callback throws.
        frames.pop();
      }
    }
    return "completed";
  };

  return { run, read, seed, finalValues: () => new Map(outerSlots) };
};

/** Detached lexical owner for only the scheduler-admitted immutable local
 * events. Missing values are never read from a newer active loop. Retained
 * locals are writable once; carry commits/re-entry belong to the original
 * ordinary scheduler and are not possible through this capability. */
const retainForGroupExecutionFrame=<T>(
  frame:ForGroupExecutionFrame<T>,required:ReadonlySet<string>,pending:ReadonlySet<string>
):ForGroupExecutionFrame<T>=>{
  const slots=new Map<string,T|number>();
  const deferred=new Set(pending);
  const {loopScopeId,iterationBindingId,iterationIndex,iterationValue}=frame;
  for(const id of pending)if(frame.read(id)!==undefined)throw new ForGroupExecutionError(`Retained local ${id} already exists`);
  for(const id of new Set([...required,iterationBindingId])){
    if(deferred.has(id))continue;
    const value=frame.read(id);
    if(value===undefined)throw new ForGroupExecutionError(`Missing retained binding ${id}`);
    slots.set(id,value);
  }
  return {loopScopeId,iterationBindingId,iterationIndex,iterationValue,
    read:id=>slots.get(id),
    visibleBindings:()=>new Map(slots),
    retain:()=>{throw new ForGroupExecutionError("Cannot retain a detached frame again");},
    declareLocal:(id,value)=>{
      if(!deferred.delete(id)||slots.has(id))throw new ForGroupExecutionError(`Unadmitted retained local ${id}`);
      slots.set(id,value);
    },
    commit:()=>{throw new ForGroupExecutionError("Cannot commit a carry from a retained frame");}
  };
};
