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

class DeepFreeze {
    static freeze( { value } ) {
        DeepFreeze.#walk( { value, seen: new WeakSet() } )

        return { value }
    }


    static #walk( { value, seen } ) {
        if( value === null || typeof value !== 'object' || seen.has( value ) === true ) { return { seen } }
        seen.add( value )
        Object.freeze( value )
        Object.values( value )
            .forEach( ( item ) => { DeepFreeze.#walk( { value: item, seen } ) } )

        return { seen }
    }
}


export { DeepFreeze }
