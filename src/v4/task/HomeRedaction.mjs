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

import { homedir } from 'node:os'


// Tool and resource answers are read by a model. The home directory carries the user name,
// so every answer that leaves core shows it as ~ (messages, dataAsString and strings in data).
class HomeRedaction {
    static #home = homedir()
    static #token = '~'


    static text( { text, home = HomeRedaction.#home } ) {
        if( typeof text !== 'string' || typeof home !== 'string' || home.length < 2 || text.includes( home ) === false ) {
            return { text }
        }

        const escaped = home.replace( /[.*+?^${}()|[\]\\]/g, '\\$&' )
        const pattern = new RegExp( `${ escaped }(?![A-Za-z0-9_-]|\\.[A-Za-z0-9_-])`, 'g' )

        return { text: text.replace( pattern, HomeRedaction.#token ) }
    }


    static struct( { struct, home = HomeRedaction.#home } ) {
        if( struct === null || typeof struct !== 'object' ) {
            return { struct }
        }

        const redacted = Object.assign( {}, struct )
        if( Array.isArray( struct[ 'messages' ] ) ) {
            redacted[ 'messages' ] = struct[ 'messages' ]
                .map( ( message ) => HomeRedaction.text( { text: message, home } ).text )
        }

        const dataAsString = struct[ 'dataAsString' ]
        const dataMayHoldHome = typeof dataAsString === 'string' ? dataAsString.includes( home ) : true
        if( typeof dataAsString === 'string' ) {
            redacted[ 'dataAsString' ] = HomeRedaction.text( { text: dataAsString, home } ).text
        }

        if( dataMayHoldHome === true && 'data' in struct ) {
            redacted[ 'data' ] = HomeRedaction.#value( { value: struct[ 'data' ], home } ).value
        }

        return { struct: redacted }
    }


    static #value( { value, home } ) {
        if( typeof value === 'string' ) {
            return { value: HomeRedaction.text( { text: value, home } ).text }
        }

        if( Array.isArray( value ) ) {
            return { value: value.map( ( item ) => HomeRedaction.#value( { value: item, home } ).value ) }
        }

        const isPlain = value !== null && typeof value === 'object' && Object.getPrototypeOf( value ) === Object.prototype
        if( isPlain === true ) {
            const entries = Object.entries( value )
                .map( ( [ key, item ] ) => [ key, HomeRedaction.#value( { value: item, home } ).value ] )

            return { value: Object.fromEntries( entries ) }
        }

        return { value }
    }
}


export { HomeRedaction }
