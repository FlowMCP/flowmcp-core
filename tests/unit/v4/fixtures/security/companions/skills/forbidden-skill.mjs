import { createHash } from 'node:crypto'

// A skill file with a real import and a top-level throw. The scan rejects the import,
// so a correct loader never runs this file and never sees the throw.
throw new Error( 'FIXTURE-EXECUTED ' + createHash( 'sha256' ).update( 'skill' ).digest( 'hex' ) )
