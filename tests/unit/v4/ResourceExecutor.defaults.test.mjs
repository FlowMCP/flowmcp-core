import { describe, test, expect, beforeAll, afterAll, afterEach } from '@jest/globals'
import Database from 'better-sqlite3'
import { mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { ResourceExecutor } from '../../../src/v4/task/ResourceExecutor.mjs'
import { ResourceDuckDbManager } from '../../../src/v4/task/ResourceDuckDbManager.mjs'


// A stored query that declares `default(N)` for a parameter must get N when the caller leaves
// the parameter out. Before, SQLite received LIMIT NULL ("datatype mismatch").

const testDir = join( tmpdir(), 'flowmcp-test-resource-defaults' )
const sqlitePath = join( testDir, 'defaults.db' )
const duckPath = join( testDir, 'defaults.duckdb' )

const limitParam = { position: { key: 'limit', value: '{{USER_PARAM}}' }, z: { primitive: 'number()', options: [ 'optional()', 'default(2)', 'min(1)', 'max(10)' ] } }
const nameParam = { position: { key: 'name', value: '{{USER_PARAM}}' }, z: { primitive: 'string()', options: [ 'min(1)' ] } }
const flagParam = { position: { key: 'active', value: '{{USER_PARAM}}' }, z: { primitive: 'boolean()', options: [ 'optional()', 'default(true)' ] } }

const sqliteDefinition = {
    source: 'sqlite',
    mode: 'in-memory',
    description: 'Defaults test.',
    database: sqlitePath,
    queries: {
        firstRows: {
            sql: 'SELECT n FROM numbers ORDER BY n LIMIT ?',
            description: 'First rows',
            parameters: [ limitParam ],
            output: { mimeType: 'application/json', schema: { type: 'array', items: { type: 'object' } } }
        },
        byNameLimited: {
            sql: 'SELECT n FROM numbers WHERE label = ? ORDER BY n LIMIT ?',
            description: 'By name',
            parameters: [ nameParam, limitParam ],
            output: { mimeType: 'application/json', schema: { type: 'array', items: { type: 'object' } } }
        }
    }
}


describe( 'ResourceExecutor — declared defaults (sqlite)', () => {
    beforeAll( () => {
        mkdirSync( testDir, { recursive: true } )
        const db = new Database( sqlitePath )
        db.exec( 'CREATE TABLE numbers (n INTEGER, label TEXT)' )
        db.exec( "INSERT INTO numbers VALUES (1, 'a'), (2, 'a'), (3, 'a'), (4, 'b')" )
        db.close()
    } )


    afterAll( () => {
        rmSync( testDir, { recursive: true, force: true } )
    } )


    test( 'a missing limit takes default(2)', async () => {
        const { struct } = await ResourceExecutor.execute( { resourceDefinition: sqliteDefinition, queryName: 'firstRows', userParams: {}, handlerMap: {} } )

        expect( struct.status ).toBe( true )
        expect( struct.data.map( ( row ) => row.n ) ).toEqual( [ 1, 2 ] )
    } )


    test( 'a given limit wins over the default', async () => {
        const { struct } = await ResourceExecutor.execute( { resourceDefinition: sqliteDefinition, queryName: 'firstRows', userParams: { limit: 3 }, handlerMap: {} } )

        expect( struct.data.map( ( row ) => row.n ) ).toEqual( [ 1, 2, 3 ] )
    } )


    test( 'defaults fill only what is missing; other values keep their position', async () => {
        const { struct } = await ResourceExecutor.execute( { resourceDefinition: sqliteDefinition, queryName: 'byNameLimited', userParams: { name: 'a' }, handlerMap: {} } )

        expect( struct.status ).toBe( true )
        expect( struct.data.map( ( row ) => row.n ) ).toEqual( [ 1, 2 ] )
    } )


    test( 'a parameter without a declared default stays missing', async () => {
        const userParams = {}
        await ResourceExecutor.execute( { resourceDefinition: sqliteDefinition, queryName: 'byNameLimited', userParams, handlerMap: {} } )

        expect( userParams ).toEqual( {} )
    } )
} )


describe( 'ResourceExecutor — declared defaults (duckdb)', () => {
    afterEach( () => { ResourceDuckDbManager.closeAll() } )


    test( 'missing number and boolean parameters take their defaults as typed values', async () => {
        mkdirSync( testDir, { recursive: true } )
        writeFileSync( duckPath, '' )
        const seen = []
        const connection = {
            run: async () => {},
            runAndReadAll: async ( sql, values ) => {
                seen.push( { sql, values } )

                return { getRowObjectsJson: () => [] }
            },
            interrupt: () => {},
            closeSync: () => {}
        }
        const duckdb = { DuckDBInstance: { create: async () => ( { connect: async () => connection, closeSync: () => {} } ) } }
        const resourceDefinition = {
            source: 'duckdb',
            description: 'Defaults test.',
            database: duckPath,
            queries: {
                active: {
                    sql: 'SELECT * FROM t WHERE active = ? LIMIT ?',
                    description: 'Active rows',
                    parameters: [ flagParam, limitParam ],
                    output: { mimeType: 'application/json', schema: { type: 'array', items: { type: 'object' } } }
                }
            }
        }
        const { struct } = await ResourceExecutor.execute( {
            resourceDefinition, resourceName: 'd', queryName: 'active', userParams: {}, handlerMap: {}, schemaRef: 'defaults', libraries: { '@duckdb/node-api': duckdb }
        } )

        expect( struct.status ).toBe( true )
        expect( seen.at( -1 ).values ).toEqual( [ true, 2 ] )
        rmSync( testDir, { recursive: true, force: true } )
    } )
} )
