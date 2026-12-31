/** Shared Space tap-versus-pan ownership. Surface-specific code owns actual
 * pointer capture and current Pick candidate authority, not this key state. */
export const isCanvasSpaceKey=(event:Pick<KeyboardEvent,"key"|"code">):boolean=>event.key===" "||event.code==="Space";

export class CanvasSpaceInput<PickSession> {
  private heldState=false;
  private pending:PickSession|null=null;
  get held():boolean{return this.heldState;}
  press(repeat:boolean,unmodified:boolean,pick:PickSession|null):void {
    if(!repeat)this.pending=unmodified?pick:null;
    this.heldState=true;
  }
  cancelTap():void{this.pending=null;}
  release():void{this.heldState=false;}
  takePending():PickSession|null{
    const pending=this.pending;this.pending=null;return pending;
  }
  clear():void{this.release();this.cancelTap();}
}
