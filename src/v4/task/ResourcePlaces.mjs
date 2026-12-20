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

import { isAbsolute, join } from 'node:path'


class ResourcePlaces {
    static #places = null


    static set( { home, cwd } ) {
        const valid = typeof home === 'string' && isAbsolute( home ) && typeof cwd === 'string' && isAbsolute( cwd )

        if( valid === false ) {
            return { status: false, error: 'RES046: resource places need an absolute home and an absolute cwd from the host' }
        }

        ResourcePlaces.#places = { home, cwd }

        return { status: true, error: null }
    }


    static clear() {
        ResourcePlaces.#places = null

        return { status: true }
    }


    static get() {
        const places = ResourcePlaces.#places

        return { places }
    }


    static resolve( { database, origin, name, schemaDir, basisFolder } ) {
        const places = ResourcePlaces.#places

        if( typeof database === 'string' ) {
            if( isAbsolute( database ) ) {
                return { resolvedPath: database, error: null }
            }

            if( places === null ) {
                return { resolvedPath: null, error: `RES046: resource "${database}" is not absolute and the host gave no resource places` }
            }

            if( database.startsWith( '~/' ) ) {
                return { resolvedPath: join( places['home'], database.slice( 2 ) ), error: null }
            }

            return { resolvedPath: join( places['cwd'], database ), error: null }
        }

        if( origin === 'inline' ) {
            if( typeof schemaDir !== 'string' || isAbsolute( schemaDir ) === false ) {
                return { resolvedPath: null, error: `RES046: inline resource "${name}" needs the absolute schema folder` }
            }

            return { resolvedPath: join( schemaDir, 'resources', name ), error: null }
        }

        if( origin !== 'project' && origin !== 'global' ) {
            return { resolvedPath: null, error: `RES026: origin must be 'global', 'project' or 'inline', got "${origin}"` }
        }

        if( places === null ) {
            return { resolvedPath: null, error: `RES046: ${origin} resource "${name}" needs resource places from the host` }
        }

        const base = origin === 'project' ? places['cwd'] : places['home']

        return { resolvedPath: join( base, `.${basisFolder}`, 'resources', name ), error: null }
    }
}


export { ResourcePlaces }
