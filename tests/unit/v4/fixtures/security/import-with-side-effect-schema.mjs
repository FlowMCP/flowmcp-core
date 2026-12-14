import { createHash } from 'node:crypto'

// A schema file whose top-level code throws when it runs. The scan rejects the
// import above, so a correct loader never runs this file and never sees the throw.
throw new Error( 'FIXTURE-EXECUTED ' + createHash( 'sha256' ).update( 'x' ).digest( 'hex' ) )
