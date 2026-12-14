import { createHash } from 'node:crypto'

// A prompt file with a real import and a top-level throw (never executed by a correct loader).
throw new Error( 'FIXTURE-EXECUTED ' + createHash( 'sha256' ).update( 'prompt' ).digest( 'hex' ) )
