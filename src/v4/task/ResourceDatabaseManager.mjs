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

import Database from 'better-sqlite3'
import { constants, copyFileSync, existsSync, readdirSync } from 'node:fs'
import { basename, dirname } from 'node:path'
import { ResourceDuckDbManager } from './ResourceDuckDbManager.mjs'
import { ResourcePlaces } from './ResourcePlaces.mjs'


class ResourceDatabaseManager {
    static #connections = new Map()
    static #backupCreated = new Set()
    static #basisFolder = 'flowmcp'


    static setBasisFolder( { basisFolder } ) {
        ResourceDatabaseManager.#basisFolder = basisFolder
    }


    static getBasisFolder() {
        const basisFolder = ResourceDatabaseManager.#basisFolder

        return { basisFolder }
    }


    static async initialize( { resources, schemaRef, schemaDir } ) {
        const messages = []

        const entries = Object.entries( resources === undefined || resources === null ? {} : resources )

        const allowedSources = [ 'sqlite', 'markdown', 'http', 'duckdb' ]

        entries
            .forEach( ( [ resourceName, resourceDef ] ) => {
                const { source } = resourceDef

                if( !allowedSources.includes( source ) ) {
                    messages.push( `RES001: Resource "${resourceName}": source must be one of 'sqlite', 'markdown', 'http', or 'duckdb', got "${source}"` )

                    return
                }

                if( source === 'http' ) {
                    ResourceDatabaseManager.#handleHttpSource( {
                        resourceName,
                        resourceDef,
                        schemaRef,
                        messages
                    } )

                    return
                }

                if( source === 'duckdb' ) {
                    // DuckDB opens lazily on the first query (async driver handed in by the
                    // caller); here only the file is checked so a missing DB is reported early.
                    const { error } = ResourceDuckDbManager.checkFile( { database: resourceDef['database'] } )

                    if( error !== null ) {
                        messages.push( `Resource "${resourceName}": ${error}` )
                    }

                    return
                }

                if( source === 'markdown' ) {
                    // Markdown resources are file-based and validated at this layer.
                    // Full markdown loading (parameter-based access, sections, search)
                    // is handled by downstream resource resolvers, not by this manager.
                    return
                }

                const key = `${schemaRef}::${resourceName}`

                if( ResourceDatabaseManager.#connections.has( key ) ) {
                    return
                }

                const { resolvedPath, error: placeError } = ResourceDatabaseManager.resolvePath( {
                    origin: resourceDef['origin'],
                    name: resourceDef['name'],
                    schemaDir,
                    database: resourceDef['database']
                } )

                if( placeError !== null ) {
                    messages.push( `Resource "${resourceName}": ${placeError}` )

                    return
                }

                const mode = resourceDef['mode'] === undefined ? 'in-memory' : resourceDef['mode']
                const { db, error } = ResourceDatabaseManager.#connect( { databasePath: resolvedPath, mode } )

                if( error ) {
                    messages.push( `Resource "${resourceName}": ${error}` )

                    return
                }

                ResourceDatabaseManager.#connections.set( key, { db, mode, databasePath: resolvedPath } )
            } )

        const status = messages.length === 0

        return { status, messages }
    }


    static getConnection( { schemaRef, resourceName } ) {
        const key = `${schemaRef}::${resourceName}`
        const entry = ResourceDatabaseManager.#connections.get( key )
        const safeEntry = entry === undefined ? null : entry
        const db = safeEntry === null ? null : safeEntry['db']
        const mode = safeEntry === null ? null : safeEntry['mode']
        const sourceUrl = safeEntry === null || safeEntry['sourceUrl'] === undefined
            ? null
            : safeEntry['sourceUrl']
        const databasePath = safeEntry === null ? null : safeEntry['databasePath']

        return { db, mode, sourceUrl, databasePath }
    }


    static openTransient( { database, origin, name, schemaDir, mode } ) {
        const resolvedMode = mode === undefined ? 'in-memory' : mode
        const { resolvedPath, error: placeError } = ResourceDatabaseManager.resolvePath( { origin, name, schemaDir, database } )

        if( placeError !== null ) {
            return { db: null, error: placeError, mode: resolvedMode, databasePath: null }
        }

        const { db, error } = ResourceDatabaseManager.#connect( { databasePath: resolvedPath, mode: resolvedMode } )

        return { db, error, mode: resolvedMode, databasePath: resolvedPath }
    }


    static closeTransient( { db } ) {
        if( db && typeof db.close === 'function' ) {
            db.close()
        }
    }


    static closeAll() {
        ResourceDatabaseManager.#connections
            .forEach( ( entry ) => {
                const { db } = entry

                if( db && typeof db.close === 'function' ) {
                    db.close()
                }
            } )

        ResourceDatabaseManager.#connections.clear()
    }


    static getConnectionCount() {
        const count = ResourceDatabaseManager.#connections.size

        return { count }
    }


    static createBackupIfNeeded( { databasePath } ) {
        if( ResourceDatabaseManager.#backupCreated.has( databasePath ) ) {
            return { created: false, backupPath: null, error: null }
        }

        if( !existsSync( databasePath ) ) {
            return { created: false, backupPath: null, error: `RES033: database "${databasePath}" not found, nothing was written` }
        }

        try {
            const prefix = `${basename( databasePath )}.backup-`
            const numbers = readdirSync( dirname( databasePath ) )
                .filter( ( entry ) => entry.startsWith( prefix ) )
                .map( ( entry ) => entry.slice( prefix.length ).match( /^(\d+)-/ ) )
                .filter( ( match ) => match !== null )
                .map( ( match ) => Number( match[ 1 ] ) )
            const next = numbers.reduce( ( highest, number ) => Math.max( highest, number ), 0 ) + 1
            const stamp = new Date()
                .toISOString()
                .replace( /\.\d{3}Z$/, 'Z' )
                .replaceAll( ':', '-' )
            const backupPath = `${databasePath}.backup-${String( next ).padStart( 3, '0' )}-${stamp}`
            copyFileSync( databasePath, backupPath, constants.COPYFILE_EXCL )
            ResourceDatabaseManager.#backupCreated.add( databasePath )

            return { created: true, backupPath, error: null }
        } catch( err ) {
            return { created: false, backupPath: null, error: `RES047: backup of "${databasePath}" failed, nothing was written: ${err.message}` }
        }
    }


    static setPlaces( { home, cwd } ) {
        return ResourcePlaces.set( { home, cwd } )
    }


    static resolvePath( { origin, name, schemaDir, database } ) {
        const filled = typeof database === 'string' && database.length > 0 ? database : undefined

        return ResourcePlaces.resolve( { database: filled, origin, name, schemaDir, basisFolder: ResourceDatabaseManager.#basisFolder } )
    }


    static #handleHttpSource( { resourceName, resourceDef, schemaRef, messages } ) {
        const { path, url } = resourceDef

        if( path === undefined || typeof path !== 'string' || path.length === 0 ) {
            messages.push(
                `RES036: Resource "${resourceName}": source='http' requires 'path' (local file)`
            )

            return
        }

        if( !existsSync( path ) ) {
            messages.push(
                `RES036: Resource "${resourceName}": source='http' requires an existing ` +
                `local file at path '${path}' (Core does not download — CLI must provide the file)`
            )

            return
        }

        const key = `${schemaRef}::${resourceName}`

        if( ResourceDatabaseManager.#connections.has( key ) ) {
            return
        }

        const { db, error } = ResourceDatabaseManager.#connect( {
            databasePath: path,
            mode: 'readonly'
        } )

        if( error ) {
            messages.push( `Resource "${resourceName}": ${error}` )

            return
        }

        const sourceUrl = url === undefined ? null : url

        ResourceDatabaseManager.#connections.set( key, {
            db,
            mode: 'readonly',
            databasePath: path,
            sourceUrl
        } )
    }


    static #connect( { databasePath, mode } ) {
        try {
            if( existsSync( databasePath ) === false ) {
                return { db: null, error: `RES033: database "${databasePath}" not found; the core never creates a database, create it first` }
            }

            if( mode === 'file-based' ) {
                const db = new Database( databasePath, { fileMustExist: true } )

                return { db, error: null }
            }

            const db = new Database( databasePath, { readonly: true } )

            return { db, error: null }
        } catch( err ) {
            const error = `Failed to open database "${databasePath}": ${err.message}`

            return { db: null, error }
        }
    }
}


export { ResourceDatabaseManager }
