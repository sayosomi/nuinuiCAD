import type {ColdComputedTopology} from './cold-computed-topology.ts'
import type {SelectivePlan} from './contracts.ts'

// Separate private terminal, never a PreparedPattern or WorkerReply.
export type ColdProbeIntent=Readonly<{id:string;predecessor:string;generation:number;file:string;offset:number}>
export type ColdProbePreparation=Readonly<{
  id:string;bundle:string;bundleHash:string;predecessorBundleHash:string;wasmHash:string;
  file:string;offset:number;intent?:ColdProbeIntent;target:ColdComputedTopology;plan:SelectivePlan
}>
export type ColdProbeRequest=Readonly<{id:string}>
export type ColdProbeReply=Readonly<{status:'cold-probe';requestId:string;coldProbeWire:string}|{status:'error';diagnostic:string}>
