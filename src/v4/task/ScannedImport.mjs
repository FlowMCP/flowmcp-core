/**
 * FlowMCP — MIT License
 *
 * DISCLAIMER: This code orchestrates calls to third-party APIs. Each API has
 * its own Terms of Services. FlowMCP makes no representation about TOS
 * compliance, data licensing, or fitness for any purpose. Users are solely
 * responsible for reviewing and adhering to each API provider's terms.
 *
 * For more information, see LICENSE.md and DISCLAIMER.md in the repo root.
 */

import { pathToFileURL } from 'node:url'
import { SecurityScanner } from './SecurityScanner.mjs'


// The single gate in front of import() for every file a schema brings along (skills,
// prompts, selections, shared lists). import() executes the file, so the static scan runs
// first; a file with a forbidden pattern is never imported. Shared lists get the stricter
// list scan. The thrown error carries the raw scan messages in `scanMessages`.
class ScannedImport {
    static #profiles = [ 'schema', 'list' ]


    static async load( { filePath, profile } ) {
        if( !ScannedImport.#profiles.includes( profile ) ) {
            throw new Error( `ScannedImport: profile must be one of ${ScannedImport.#profiles.join( ', ' )}, got "${profile}"` )
        }

        const { status, messages } = profile === 'list'
            ? await SecurityScanner.scanList( { filePath } )
            : await SecurityScanner.scan( { filePath } )

        if( status === false ) {
            const error = new Error( messages.join( '; ' ) )
            error.scanMessages = messages

            throw error
        }

        const module = await import( pathToFileURL( filePath ).href )

        return { module }
    }
}


export { ScannedImport }
