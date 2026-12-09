import { describe, test, expect, afterEach } from '@jest/globals'
import { ResourceExecutor } from '../../../src/v4/task/ResourceExecutor.mjs'
import { ResourceDuckDbManager } from '../../../src/v4/task/ResourceDuckDbManager.mjs'
import { ResourceValidator } from '../../../src/v4/task/ResourceValidator.mjs'
import { ResourceDatabaseManager } from '../../../src/v4/task/ResourceDatabaseManager.mjs'
import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'


const testDir = join( tmpdir(), 'flowmcp-test-resource-duckdb' )
const testDbPath = join( testDir, 'test.duckdb' )
mkdirSync( testDir, { recursive: true } )
writeFileSync( testDbPath, '' )


// A fake '@duckdb/node-api' module: records instance options and every SQL string,
// answers runAndReadAll with the rows given at construction time. No DB is opened.
const fakeDuckDb = ( { rows, failOn } ) => {
    const seen = { options: null, run: [], read: [] }
    const connection = {
        run: async ( sql ) => { seen.run.push( sql ) },
        runAndReadAll: async ( sql, values ) => {
            seen.read.push( { sql, values } )
            if( failOn !== undefined && sql.includes( failOn ) ) {
                throw new Error( 'boom' )
            }

            return { getRowObjectsJson: () => rows }
        },
        interrupt: () => {},
        closeSync: () => {}
    }
    const duckdb = {
        DuckDBInstance: {
            create: async ( path, options ) => {
                seen.options = options

                return { connect: async () => connection, closeSync: () => {} }
            }
        }
    }

    return { duckdb, seen }
}


const resourceDefinition = {
    source: 'duckdb',
    description: 'Test DuckDB resource.',
    database: testDbPath,
    queries: {
        byName: {
            sql: 'SELECT * FROM poi WHERE name = ?',
            description: 'Find by name',
            parameters: [ { position: { key: 'name', value: '{{USER_PARAM}}' }, z: { primitive: 'string()', options: [] } } ],
            output: { mimeType: 'application/json', schema: { type: 'array', items: { type: 'object' } } }
        }
    }
}


const run = async ( { queryName, userParams, duckdb, handlerMap } ) => {
    const libraries = duckdb === null ? {} : { '@duckdb/node-api': duckdb }
    const { struct } = await ResourceExecutor.execute( {
        resourceDefinition, resourceName: 'testDb', queryName, userParams, handlerMap, schemaRef: 'test', libraries
    } )

    return { struct }
}


afterEach( () => { ResourceDuckDbManager.closeAll() } )


describe( 'ResourceExecutor — source duckdb', () => {
    test( 'runSql wraps a SELECT with the default row limit', async () => {
        const { duckdb, seen } = fakeDuckDb( { rows: [ { n: '3' } ] } )
        const { struct } = await run( { queryName: 'runSql', userParams: { sql: 'SELECT count(*) n FROM poi;' }, duckdb } )
        expect( struct['status'] ).toBe( true )
        expect( struct['data'] ).toEqual( [ { n: '3' } ] )
        expect( seen.read[ 0 ].sql ).toBe( 'SELECT * FROM ( SELECT count(*) n FROM poi ) AS runsql_result LIMIT 100' )
    } )

    test( 'runSql caps the limit at 1000', async () => {
        const { duckdb, seen } = fakeDuckDb( { rows: [] } )
        await run( { queryName: 'runSql', userParams: { sql: 'WITH x AS ( SELECT 1 ) SELECT * FROM x', limit: 5000 }, duckdb } )
        expect( seen.read[ 0 ].sql ).toContain( 'LIMIT 1000' )
    } )

    test( 'runSql rejects non-SELECT statements', async () => {
        const { duckdb, seen } = fakeDuckDb( { rows: [] } )
        const { struct } = await run( { queryName: 'runSql', userParams: { sql: 'DROP TABLE poi' }, duckdb } )
        expect( struct['status'] ).toBe( false )
        expect( struct['messages'][ 0 ] ).toContain( 'Only SELECT' )
        expect( seen.read.length ).toBe( 0 )
    } )

    test( 'runSql rejects more than one statement', async () => {
        const { duckdb } = fakeDuckDb( { rows: [] } )
        const { struct } = await run( { queryName: 'runSql', userParams: { sql: 'SELECT 1; SELECT 2' }, duckdb } )
        expect( struct['status'] ).toBe( false )
        expect( struct['messages'][ 0 ] ).toContain( 'single statement' )
    } )

    test( 'opens read-only, capped, and locks the configuration', async () => {
        const { duckdb, seen } = fakeDuckDb( { rows: [] } )
        await run( { queryName: 'runSql', userParams: { sql: 'SELECT 1' }, duckdb } )
        expect( seen.options ).toEqual( { access_mode: 'READ_ONLY', threads: '2', memory_limit: '2GB' } )
        expect( seen.run ).toContain( 'SET enable_external_access = false; SET lock_configuration = true' )
    } )

    test( 'describeTables reads information_schema', async () => {
        const { duckdb, seen } = fakeDuckDb( { rows: [ { table_name: 'poi', column: 'name', type: 'VARCHAR' } ] } )
        const { struct } = await run( { queryName: 'describeTables', userParams: {}, duckdb } )
        expect( struct['data'][ 0 ]['table_name'] ).toBe( 'poi' )
        expect( seen.read[ 0 ].sql ).toContain( 'information_schema.columns' )
    } )

    test( 'declared query passes parameters positionally', async () => {
        const { duckdb, seen } = fakeDuckDb( { rows: [] } )
        await run( { queryName: 'byName', userParams: { name: 'Hauptbahnhof' }, duckdb } )
        expect( seen.read[ 0 ] ).toEqual( { sql: 'SELECT * FROM poi WHERE name = ?', values: [ 'Hauptbahnhof' ] } )
    } )

    test( 'postRequest handler transforms the rows', async () => {
        const { duckdb } = fakeDuckDb( { rows: [ { a: 1 } ] } )
        const handlerMap = { byName: { postRequest: async ( { response } ) => ( { response: response.length } ) } }
        const { struct } = await run( { queryName: 'byName', userParams: { name: 'x' }, duckdb, handlerMap } )
        expect( struct['data'] ).toBe( 1 )
    } )

    test( 'missing driver library fails with RES040', async () => {
        const { struct } = await run( { queryName: 'runSql', userParams: { sql: 'SELECT 1' }, duckdb: null } )
        expect( struct['status'] ).toBe( false )
        expect( struct['messages'][ 0 ] ).toContain( 'RES040' )
    } )

    test( 'SQL error is reported, not thrown', async () => {
        const { duckdb } = fakeDuckDb( { rows: [], failOn: 'broken' } )
        const { struct } = await run( { queryName: 'runSql', userParams: { sql: 'SELECT broken' }, duckdb } )
        expect( struct['status'] ).toBe( false )
        expect( struct['messages'][ 0 ] ).toContain( 'SQL error: boom' )
    } )
} )


describe( 'duckdb source — validation and initialization', () => {
    test( 'ResourceValidator accepts a duckdb resource', () => {
        const { status, messages } = ResourceValidator.validate( { resources: { testDb: resourceDefinition } } )
        expect( messages ).toEqual( [] )
        expect( status ).toBe( true )
    } )

    test( 'ResourceValidator requires the .duckdb extension', () => {
        const resources = { testDb: { ...resourceDefinition, database: '/tmp/x.db' } }
        const { messages } = ResourceValidator.validate( { resources } )
        expect( messages.join( ' ' ) ).toContain( 'Must end with ".duckdb"' )
    } )

    test( 'initialize reports a missing database file (RES041)', async () => {
        const resources = { testDb: { ...resourceDefinition, database: join( testDir, 'missing.duckdb' ) } }
        const { status, messages } = await ResourceDatabaseManager.initialize( { resources, schemaRef: 'duck-missing' } )
        expect( status ).toBe( false )
        expect( messages[ 0 ] ).toContain( 'RES041' )
    } )

    test( 'initialize accepts an existing database file', async () => {
        const { status } = await ResourceDatabaseManager.initialize( { resources: { testDb: resourceDefinition }, schemaRef: 'duck-ok' } )
        expect( status ).toBe( true )
    } )
} )
