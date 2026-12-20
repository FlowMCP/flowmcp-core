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

import { ResourceDatabaseManager } from './ResourceDatabaseManager.mjs'
import { ResourceMarkdownLoader } from './ResourceMarkdownLoader.mjs'
import { ResourceDuckDbManager } from './ResourceDuckDbManager.mjs'
import { ZodBuilder } from './ZodBuilder.mjs'


class ResourceExecutor {
    static #RUN_SQL_DEFINITION = {
        sql: '{{DYNAMIC_SQL}}',
        description: 'Execute a custom SQL query against the database',
        parameters: [
            {
                position: { key: 'sql', value: '{{USER_PARAM}}' },
                z: { primitive: 'string()', options: [ 'min(1)' ] }
            },
            {
                position: { key: 'limit', value: '{{USER_PARAM}}' },
                z: { primitive: 'number()', options: [] }
            }
        ],
        output: {
            mimeType: 'application/json',
            schema: { type: 'array', items: { type: 'object' } }
        }
    }


    static #DESCRIBE_TABLES_DEFINITION = {
        sql: "SELECT m.name as table_name, p.name as column, p.type FROM sqlite_master m JOIN pragma_table_info(m.name) p WHERE m.type = 'table'",
        description: 'Returns database schema as structured rows (table_name, column, type) for AI-friendly discovery',
        parameters: [],
        output: {
            mimeType: 'application/json',
            schema: {
                type: 'array',
                items: {
                    type: 'object',
                    properties: {
                        table_name: { type: 'string', description: 'Table name' },
                        column: { type: 'string', description: 'Column name' },
                        type: { type: 'string', description: 'SQLite column type' }
                    }
                }
            }
        }
    }


    static #DUCKDB_DESCRIBE_SQL = "SELECT table_name, column_name AS column, data_type AS type FROM information_schema.columns WHERE table_schema = 'main' ORDER BY table_name, ordinal_position"
    static #DUCKDB_LIBRARY = '@duckdb/node-api'


    static async execute( { resourceDefinition, resourceName, queryName, userParams, handlerMap, schemaRef, libraries } ) {
        const source = resourceDefinition['source'] || 'sqlite'

        if( source === 'duckdb' ) {
            const { struct } = await ResourceExecutor.#executeDuckDb( {
                resourceDefinition,
                queryName,
                userParams: userParams || {},
                handlerMap,
                libraries
            } )

            return { struct }
        }

        if( source === 'markdown' ) {
            const { struct } = ResourceExecutor.#executeMarkdown( {
                resourceDefinition,
                userParams: userParams || {}
            } )

            return { struct }
        }

        const { struct } = await ResourceExecutor.#executeSqlite( {
            resourceDefinition,
            resourceName,
            queryName,
            userParams,
            handlerMap,
            schemaRef
        } )

        return { struct }
    }


    static #executeMarkdown( { resourceDefinition, userParams } ) {
        const struct = {
            status: true,
            messages: [],
            data: null
        }

        const { resolvedPath, error: placeError } = ResourceExecutor.#resolveMarkdownPath( { resourceDefinition } )

        if( placeError !== null ) {
            struct['status'] = false
            struct['messages'].push( placeError )

            return { struct }
        }

        let content = null

        try {
            const loaded = ResourceMarkdownLoader.load( { filePath: resolvedPath } )
            content = loaded['content']
        } catch( readError ) {
            struct['status'] = false
            struct['messages'].push( `Failed to read markdown file "${resolvedPath}": ${readError.message}` )

            return { struct }
        }

        const { section, lines, search } = userParams

        if( section ) {
            const { result } = ResourceMarkdownLoader.getSection( { content, section } )

            if( result === null ) {
                struct['status'] = false
                struct['messages'].push( `Section "${section}" not found in document` )

                return { struct }
            }

            struct['data'] = result

            return { struct }
        }

        if( lines ) {
            const { from, to, error } = ResourceMarkdownLoader.parseLineRange( { lines } )

            if( error ) {
                struct['status'] = false
                struct['messages'].push( error )

                return { struct }
            }

            const { result } = ResourceMarkdownLoader.getLines( { content, from, to } )
            struct['data'] = result

            return { struct }
        }

        if( search ) {
            const { results } = ResourceMarkdownLoader.searchContent( { content, search } )
            struct['data'] = results

            return { struct }
        }

        struct['data'] = content

        return { struct }
    }


    static #resolveMarkdownPath( { resourceDefinition } ) {
        const { origin, name, schemaDir } = resourceDefinition
        const { resolvedPath, error } = ResourceDatabaseManager.resolvePath( { origin, name, schemaDir } )

        return { resolvedPath, error }
    }


    static async #executeSqlite( { resourceDefinition, resourceName, queryName, userParams, handlerMap, schemaRef } ) {
        const struct = {
            status: true,
            messages: [],
            data: null
        }

        const mode = resourceDefinition['mode'] || 'in-memory'
        const { queries } = resourceDefinition

        const isRunSql = queryName === 'runSql' && !queries['runSql']
        const isDescribeTables = queryName === 'describeTables' && !queries['describeTables']

        const queryDef = isRunSql
            ? ResourceExecutor.#RUN_SQL_DEFINITION
            : isDescribeTables
                ? ResourceExecutor.#DESCRIBE_TABLES_DEFINITION
                : queries[ queryName ]

        if( !queryDef ) {
            struct['status'] = false
            struct['messages'].push( `Query "${queryName}" not found in resource` )

            return { struct }
        }

        let db = null
        let isTransient = false
        let connectionMode = mode
        let databasePath = null

        if( schemaRef && resourceName ) {
            const result = ResourceDatabaseManager.getConnection( { schemaRef, resourceName } )
            db = result['db']
            connectionMode = result['mode'] || mode
            databasePath = result['databasePath']
        }

        if( !db ) {
            const result = ResourceDatabaseManager.openTransient( {
                database: resourceDefinition['database'],
                origin: resourceDefinition['origin'],
                name: resourceDefinition['name'],
                schemaDir: resourceDefinition['schemaDir'],
                mode
            } )

            db = result['db']
            isTransient = true
            databasePath = result['databasePath']

            if( result['error'] ) {
                struct['status'] = false
                struct['messages'].push( result['error'] )

                return { struct }
            }
        }

        try {
            const { sql, parameters } = queryDef
            const isDynamicSql = sql === '{{DYNAMIC_SQL}}'

            if( isDynamicSql ) {
                const { struct: dynamicResult } = ResourceExecutor.#executeDynamicSql( {
                    db,
                    userParams,
                    struct,
                    mode: connectionMode,
                    databasePath
                } )

                if( !dynamicResult['status'] ) {
                    return { struct: dynamicResult }
                }

                struct['data'] = dynamicResult['data']
            } else {
                const { params } = ResourceExecutor.#withDefaults( { parameters, userParams } )
                const paramValues = ( parameters || [] )
                    .map( ( param ) => {
                        const { position } = param
                        const { key } = position
                        const value = params[ key ]

                        return value
                    } )

                const stmt = db.prepare( sql )
                const results = paramValues.length > 0
                    ? stmt.all( ...paramValues )
                    : stmt.all()

                struct['data'] = results
            }
        } catch( sqlError ) {
            struct['status'] = false
            struct['messages'].push( `SQL error: ${sqlError.message}` )

            return { struct }
        } finally {
            if( isTransient ) {
                ResourceDatabaseManager.closeTransient( { db } )
            }
        }

        const { struct: finalStruct } = await ResourceExecutor.#applyPostRequest( { struct, handlerMap, queryName, queryDef, userParams } )

        return { struct: finalStruct }
    }


    static async #applyPostRequest( { struct, handlerMap, queryName, queryDef, userParams } ) {
        const handler = handlerMap
        const effectiveHandler = handler || {}
        const resourceHandler = effectiveHandler[ queryName ] || {}

        if( resourceHandler['postRequest'] ) {
            try {
                const result = await resourceHandler['postRequest']( {
                    response: struct['data'],
                    struct: { queryName, sql: queryDef['sql'] },
                    payload: { ...userParams }
                } )

                if( result['response'] !== undefined ) {
                    struct['data'] = result['response']
                }
            } catch( handlerError ) {
                struct['status'] = false
                struct['messages'].push( `postRequest error: ${handlerError.message}` )

                return { struct }
            }
        }

        return { struct }
    }


    // source: 'duckdb' — always read-only. runSql accepts SELECT/WITH only and is
    // wrapped with a row limit; describeTables reads information_schema.
    static async #executeDuckDb( { resourceDefinition, queryName, userParams, handlerMap, libraries } ) {
        const struct = {
            status: true,
            messages: [],
            data: null
        }

        const { queries, database } = resourceDefinition
        const effectiveLibraries = libraries || {}
        const duckdb = effectiveLibraries[ ResourceExecutor.#DUCKDB_LIBRARY ]

        if( duckdb === undefined || duckdb === null ) {
            struct['status'] = false
            struct['messages'].push( `RES040: DuckDB resource needs the library "${ResourceExecutor.#DUCKDB_LIBRARY}" — declare it in requiredLibraries and install it` )

            return { struct }
        }

        const declared = ( queries || {} )[ queryName ]
        const isRunSql = queryName === 'runSql' && declared === undefined
        const isDescribeTables = queryName === 'describeTables' && declared === undefined

        const queryDef = isRunSql
            ? ResourceExecutor.#RUN_SQL_DEFINITION
            : isDescribeTables
                ? { ...ResourceExecutor.#DESCRIBE_TABLES_DEFINITION, sql: ResourceExecutor.#DUCKDB_DESCRIBE_SQL }
                : declared

        if( !queryDef ) {
            struct['status'] = false
            struct['messages'].push( `Query "${queryName}" not found in resource` )

            return { struct }
        }

        const { sql: finalSql, values, error } = ResourceExecutor.#buildDuckDbSql( { queryDef, userParams } )

        if( error !== null ) {
            struct['status'] = false
            struct['messages'].push( error )

            return { struct }
        }

        try {
            const { rows, messages } = await ResourceDuckDbManager.query( { duckdb, database, sql: finalSql, values } )
            messages
                .forEach( ( message ) => { struct['messages'].push( message ) } )
            struct['data'] = rows
        } catch( sqlError ) {
            struct['status'] = false
            struct['messages'].push( `SQL error: ${sqlError.message}` )

            return { struct }
        }

        const { struct: finalStruct } = await ResourceExecutor.#applyPostRequest( { struct, handlerMap, queryName, queryDef, userParams } )

        return { struct: finalStruct }
    }


    static #buildDuckDbSql( { queryDef, userParams } ) {
        const { sql, parameters } = queryDef

        if( sql !== '{{DYNAMIC_SQL}}' ) {
            const { params } = ResourceExecutor.#withDefaults( { parameters, userParams } )
            const values = ( parameters || [] )
                .map( ( param ) => {
                    const { position } = param
                    const { key } = position
                    const value = params[ key ]

                    return value
                } )

            return { sql, values, error: null }
        }

        const userSql = userParams['sql']

        if( !userSql || typeof userSql !== 'string' ) {
            return { sql: null, values: [], error: 'Dynamic SQL: "sql" parameter is required and must be a string' }
        }

        const trimmed = userSql.trim().replace( /;+\s*$/, '' )
        const upper = trimmed.toUpperCase()
        const isSelect = upper.startsWith( 'SELECT' ) || upper.startsWith( 'WITH' ) || upper.startsWith( 'FROM' )

        if( !isSelect ) {
            return { sql: null, values: [], error: 'Dynamic SQL: Only SELECT / WITH statements are allowed (DuckDB resources are read-only)' }
        }

        if( trimmed.includes( ';' ) ) {
            return { sql: null, values: [], error: 'Dynamic SQL: Only a single statement is allowed' }
        }

        const requested = userParams['limit'] === undefined ? 100 : userParams['limit']
        const limit = Math.min( requested, 1000 )
        const wrapped = `SELECT * FROM ( ${trimmed} ) AS runsql_result LIMIT ${limit}`

        return { sql: wrapped, values: [], error: null }
    }


    // A parameter the caller left out takes the default its query declares (`default(N)` in
    // z.options), read through ZodBuilder exactly as for tools. Given values stay untouched;
    // a parameter without a declared default stays undefined.
    static #withDefaults( { parameters, userParams } ) {
        const given = userParams === undefined || userParams === null ? {} : userParams
        const declared = ( parameters || [] )
            .filter( ( param ) => param !== null && typeof param === 'object' && param[ 'position' ] !== undefined && param[ 'z' ] !== undefined )
        const zodSchema = ZodBuilder.getZodSchema( { route: { parameters: declared } } )
        const params = Object.entries( zodSchema )
            .reduce( ( acc, [ key, zodType ] ) => {
                if( acc[ key ] !== undefined ) { return acc }
                const parsed = zodType.safeParse( undefined )
                if( parsed.success === true && parsed.data !== undefined ) { acc[ key ] = parsed.data }

                return acc
            }, Object.assign( {}, given ) )

        return { params }
    }


    static injectRunSql( { queries, mode } ) {
        if( queries['runSql'] ) {
            return { queries }
        }

        const description = mode === 'file-based'
            ? 'Execute any SQL statement against the database'
            : 'Execute a SELECT query against the database (read-only)'

        const injected = {
            ...queries,
            runSql: {
                ...ResourceExecutor.#RUN_SQL_DEFINITION,
                description
            }
        }

        return { queries: injected }
    }


    static injectDescribeTables( { queries } ) {
        if( queries['describeTables'] ) {
            return { queries }
        }

        const injected = {
            ...queries,
            describeTables: { ...ResourceExecutor.#DESCRIBE_TABLES_DEFINITION }
        }

        return { queries: injected }
    }


    static #executeDynamicSql( { db, userParams, struct, mode, databasePath } ) {
        const userSql = userParams['sql']

        if( !userSql || typeof userSql !== 'string' ) {
            struct['status'] = false
            struct['messages'].push( 'Dynamic SQL: "sql" parameter is required and must be a string' )

            return { struct }
        }

        const trimmed = userSql.trim()

        if( mode === 'in-memory' ) {
            if( !trimmed.toUpperCase().startsWith( 'SELECT' ) && !trimmed.toUpperCase().startsWith( 'WITH' ) ) {
                struct['status'] = false
                struct['messages'].push( 'Dynamic SQL: Only SELECT statements are allowed in in-memory mode' )

                return { struct }
            }
        }

        if( mode === 'file-based' && databasePath ) {
            const isWrite = ResourceExecutor.#isWriteStatement( { sql: trimmed } )

            if( isWrite ) {
                const { error: backupError } = ResourceDatabaseManager.createBackupIfNeeded( { databasePath } )

                if( backupError !== null ) {
                    struct['status'] = false
                    struct['messages'].push( backupError )

                    return { struct }
                }
            }
        }

        const isSelect = trimmed.toUpperCase().startsWith( 'SELECT' ) || trimmed.toUpperCase().startsWith( 'WITH' )

        if( isSelect ) {
            const limit = Math.min( userParams['limit'] || 100, 1000 )
            const hasLimit = /\bLIMIT\b/i.test( trimmed )
            const finalSql = hasLimit ? trimmed : `${trimmed} LIMIT ${limit}`

            const stmt = db.prepare( finalSql )
            const results = stmt.all()

            struct['data'] = results
        } else {
            const stmt = db.prepare( trimmed )
            const info = stmt.run()

            struct['data'] = {
                changes: info['changes'],
                lastInsertRowid: info['lastInsertRowid']
            }
        }

        return { struct }
    }


    static #isWriteStatement( { sql } ) {
        const upper = sql.toUpperCase()
        const writeKeywords = [ 'INSERT', 'UPDATE', 'DELETE', 'CREATE', 'ALTER', 'DROP', 'REPLACE', 'TRUNCATE' ]

        const found = writeKeywords
            .find( ( keyword ) => {
                const match = upper.startsWith( keyword )

                return match
            } )

        return found !== undefined
    }
}


export { ResourceExecutor }
