/** Backward-compatible entry point for the same paired native drag owner. */
import {main} from "./capturePairedVscodeNativeDrag";
main().catch(error=>{console.error(error);process.exitCode=1});
