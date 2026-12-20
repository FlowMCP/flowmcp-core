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

import { existsSync } from 'node:fs'

import { ResourcePlaces } from './ResourcePlaces.mjs'


// DuckDB resource source (source: 'duckdb'). Counterpart of ResourceDatabaseManager
// (SQLite): DuckDB is asynchronous, so it lives in its own module. The driver
// '@duckdb/node-api' is NOT a core dependency — the schema declares it in
// requiredLibraries and the caller hands the loaded module in (`duckdb`).
//
// Every database is opened READ_ONLY and capped (threads, memory). After the
// optional extensions are loaded, external file access is switched off and the
// configuration is locked, so a query can neither read other files (read_csv,
// ATTACH, COPY) nor lift the caps.
class ResourceDuckDbManager {
    static #instances = new Map()
    static #THREADS = '2'
    static #MEMORY_LIMIT = '2GB'
    static #TIMEOUT_MS = 30000
    static #EXTENSIONS = [ 'spatial' ]


    static resolvePath( { database } ) {
        return ResourcePlaces.resolve( { database, origin: null, name: database, schemaDir: null, basisFolder: null } )
    }


    static checkFile( { database } ) {
        const { resolvedPath, error: placeError } = ResourceDuckDbManager.resolvePath( { database } )

        if( placeError !== null ) {
            return { error: placeError }
        }

        const exists = existsSync( resolvedPath )
        const error = exists
            ? null
            : `RES041: DuckDB database not found at "${resolvedPath}"`

        return { error }
    }


    static async query( { duckdb, database, sql, values } ) {
        const { connection, messages } = await ResourceDuckDbManager.#getConnection( { duckdb, database } )
        const effectiveValues = Array.isArray( values ) && values.length > 0 ? values : undefined

        const timer = setTimeout( () => { connection.interrupt() }, ResourceDuckDbManager.#TIMEOUT_MS )

        try {
            const reader = await connection.runAndReadAll( sql, effectiveValues )
            const rows = reader.getRowObjectsJson()

            return { rows, messages }
        } finally {
            clearTimeout( timer )
        }
    }


    static closeAll() {
        ResourceDuckDbManager.#instances
            .forEach( ( entry ) => {
                const { connection, instance } = entry
                connection.closeSync()
                instance.closeSync()
            } )

        ResourceDuckDbManager.#instances.clear()
    }


    static async #getConnection( { duckdb, database } ) {
        const { resolvedPath, error: placeError } = ResourceDuckDbManager.resolvePath( { database } )

        if( placeError !== null ) {
            throw new Error( placeError )
        }

        const cached = ResourceDuckDbManager.#instances.get( resolvedPath )

        if( cached !== undefined ) {
            return { connection: cached['connection'], messages: [] }
        }

        const { error } = ResourceDuckDbManager.checkFile( { database } )

        if( error !== null ) {
            throw new Error( error )
        }

        const instance = await duckdb.DuckDBInstance.create( resolvedPath, {
            access_mode: 'READ_ONLY',
            threads: ResourceDuckDbManager.#THREADS,
            memory_limit: ResourceDuckDbManager.#MEMORY_LIMIT
        } )
        const connection = await instance.connect()
        const messages = []

        await ResourceDuckDbManager.#EXTENSIONS
            .reduce( ( promise, extension ) => promise.then( async () => {
                try {
                    await connection.run( `LOAD ${extension}` )
                } catch( loadError ) {
                    messages.push( `RES042: DuckDB extension "${extension}" not loaded — ${loadError.message}` )
                }
            } ), Promise.resolve() )

        await connection.run( 'SET enable_external_access = false; SET lock_configuration = true' )

        ResourceDuckDbManager.#instances.set( resolvedPath, { instance, connection } )

        return { connection, messages }
    }
}


export { ResourceDuckDbManager }
