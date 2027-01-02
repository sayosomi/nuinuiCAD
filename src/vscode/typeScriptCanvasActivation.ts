// Host-owned current ordinary Canvas context. The browser may retain a held
// intent across exactly one inactive -> active transition, never an old drag
// request or a generic enabled epoch.
export type NumericCanvasScope=Readonly<{session:string;generation:number;revision:number;fingerprint:string}>
export type NumericCanvasState=Readonly<{epoch:number;active:boolean;enabled:boolean;scope?:NumericCanvasScope}>
export type NumericActivationIntent=Readonly<{epoch:number;scope:NumericCanvasScope;inactiveObserved:boolean}>
export function matchesNumericOwnerReply(intent:number,currentIntent:number|undefined,epoch:number,currentEpoch:number){
  return Number.isSafeInteger(intent)&&intent>0&&intent===currentIntent&&epoch===currentEpoch
}
export function sameNumericCanvasScope(a:NumericCanvasScope|undefined,b:NumericCanvasScope|undefined){
  return !!a&&!!b&&a.session===b.session&&a.generation===b.generation&&a.revision===b.revision&&a.fingerprint===b.fingerprint
}
type NumericScopeContext=Readonly<{session:string;generation:number;fingerprint:string;ordinaryCurrent:boolean}>
export function isCurrentNumericScope(scope:NumericCanvasScope|undefined,context:NumericScopeContext){
  return context.ordinaryCurrent&&!!scope&&Number.isSafeInteger(scope.revision)&&scope.revision>0&&scope.session===context.session&&scope.generation===context.generation&&scope.fingerprint===context.fingerprint
}
export function canSynchronizeNumericEpoch(state:NumericCanvasState,epoch:number,context:NumericScopeContext&{visible:boolean;activeDrag:boolean}){
  return Number.isSafeInteger(state.epoch)&&state.epoch>epoch&&state.enabled===true&&context.visible&&!context.activeDrag&&isCurrentNumericScope(state.scope,context)
}
export function numericActivationMatches(intent:NumericActivationIntent,state:NumericCanvasState|undefined,predecessor:NumericCanvasState|undefined){
  return intent.inactiveObserved&&state?.active===true&&state.enabled&&predecessor?.active===false&&predecessor.enabled&&predecessor.epoch===intent.epoch&&state.epoch===intent.epoch+1&&
    sameNumericCanvasScope(intent.scope,predecessor.scope)&&sameNumericCanvasScope(intent.scope,state.scope)
}

/** Single held intent's custody. An invalidation is terminal, even if a
 * subsequent receipt restores identical values. Product pointer/context
 * ownership supplies the live facts; the lane cannot manufacture them. */
export class NumericActivationLane {
  private inactiveObserved:boolean
  private offered?:NumericCanvasState
  private terminal=false
  readonly epoch:number
  readonly scope:NumericCanvasScope
  constructor(state:NumericCanvasState&{scope:NumericCanvasScope}){
    this.epoch=state.epoch;this.scope={...state.scope};this.inactiveObserved=!state.active
  }
  get offer(){return this.offered}
  get canProbeCurrent(){return !this.terminal&&!this.offered&&!this.inactiveObserved}
  retire(){this.terminal=true;this.offered=undefined}
  observe(state:NumericCanvasState){
    if(this.terminal)return false
    if(!sameNumericCanvasScope(this.scope,state.scope)){this.retire();return false}
    if(!this.offered&&!state.active&&state.epoch===this.epoch){this.inactiveObserved=true;return true}
    // An identical active observation alone is not an owner grant. Only
    // the correlated request receipt below can resolve a tentative return.
    if(this.canProbeCurrent&&state.active&&state.epoch===this.epoch)return true
    if(this.offered&&state.active&&state.epoch===this.offered.epoch)return true
    this.retire();return false
  }
  grant(state:NumericCanvasState|undefined,predecessor:NumericCanvasState|undefined){
    if(this.terminal||this.offered)return false
    if(!numericActivationMatches({epoch:this.epoch,scope:this.scope,inactiveObserved:this.inactiveObserved},state,predecessor)){this.retire();return false}
    this.offered=state;return true
  }
  grantCurrent(state:NumericCanvasState|undefined){
    if(!this.canProbeCurrent||!state?.active||!state.enabled||state.epoch!==this.epoch||!sameNumericCanvasScope(this.scope,state.scope))return false
    this.offered=state;return true
  }
  consume(current:NumericCanvasState|undefined,facts:{context:boolean;captured:boolean;held:boolean;visible:boolean;focused:boolean}):'wait'|'refuse'|'consume'{
    if(this.terminal)return 'refuse'
    if(!facts.context||!facts.captured||!facts.held||!facts.visible){this.retire();return 'refuse'}
    if(!this.offered)return 'wait'
    if(!current?.active||!current.enabled||current.epoch!==this.offered.epoch||!sameNumericCanvasScope(current.scope,this.scope)){this.retire();return 'refuse'}
    if(!facts.focused)return 'wait'
    this.retire();return 'consume'
  }
}
