import { describe, test, expect, beforeAll, afterAll } from '@jest/globals'
import { FlowMCP } from '../../../src/v4/index.mjs'
import { ResourceDatabaseManager } from '../../../src/v4/task/ResourceDatabaseManager.mjs'
import Database from 'better-sqlite3'
import { mkdirSync, rmSync, existsSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { homedir, tmpdir } from 'node:os'


// Test isolation (Memo 032): DBs live under the OS tmpdir, never ~/.flowmcp.
const testDbDir = join( tmpdir(), 'flowmcp-v4-facade-test' )
const memDbPath = join( testDbDir, 'tokens-mem.db' )
const fileDbPath = join( testDbDir, 'tokens-file.db' )


function seedDatabase( { path } ) {
    const db = new Database( path )
    db.exec( 'CREATE TABLE IF NOT EXISTS tokens (symbol TEXT, name TEXT, decimals INTEGER)' )
    db.exec( "INSERT INTO tokens VALUES ('ETH', 'Ethereum', 18)" )
    db.close()
}


describe( 'v4 FlowMCP facade (Memo 152 / PRD-006)', () => {
    beforeAll( () => {
        mkdirSync( testDbDir, { recursive: true } )
        seedDatabase( { path: memDbPath } )
        seedDatabase( { path: fileDbPath } )
    } )


    afterAll( () => {
        try {
            rmSync( testDbDir, { recursive: true, force: true } )
        } catch( err ) {
            // ignore cleanup errors
        }
    } )


    describe( 'A-02 — load-bearing members exist', () => {
        const members = [
            'loadSchema', 'fetch', 'executeResource', 'resolveSharedLists',
            'interpolateEnum', 'createHandlers', 'initializeResourceDbs',
            'validateMain', 'scanSecurity', 'prepareServerTool',
            'formatToolResult', 'buildToolName'
        ]

        members
            .forEach( ( member ) => {
                test( `FlowMCP.${member} is a static function`, () => {
                    expect( typeof FlowMCP[ member ] ).toBe( 'function' )
                } )
            } )
    } )


    describe( 'A-03 — executeResource against a sqlite fixture', () => {
        test( 'returns a struct with data for an in-memory SELECT', async () => {
            const resourceDefinition = {
                source: 'sqlite',
                mode: 'in-memory',
                description: 'Token lookup.',
                database: memDbPath,
                queries: {
                    bySymbol: {
                        sql: 'SELECT * FROM tokens WHERE symbol = ?',
                        description: 'Find tokens by symbol',
                        parameters: [
                            {
                                position: { key: 'symbol', value: '{{USER_PARAM}}' },
                                z: { primitive: 'string()', options: [ 'min(1)' ] }
                            }
                        ],
                        output: {
                            mimeType: 'application/json',
                            schema: { type: 'array', items: { type: 'object' } }
                        }
                    }
                }
            }

            const { struct } = await FlowMCP.executeResource( {
                resourceDefinition,
                queryName: 'bySymbol',
                userParams: { symbol: 'ETH' },
                handlerMap: {}
            } )

            expect( struct[ 'status' ] ).toBe( true )
            expect( struct[ 'data' ].length ).toBe( 1 )
            expect( struct[ 'data' ][ 0 ][ 'symbol' ] ).toBe( 'ETH' )
        } )
    } )


    describe( 'A-04 — sqlite WRITE path exercises createBackupIfNeeded', () => {
        test( 'v4 ResourceDatabaseManager exposes createBackupIfNeeded', () => {
            expect( typeof ResourceDatabaseManager.createBackupIfNeeded ).toBe( 'function' )
        } )


        test( 'file-based write via executeResource throws no TypeError and creates a backup', async () => {
            const resourceDefinition = {
                source: 'sqlite',
                mode: 'file-based',
                description: 'Token writer.',
                database: fileDbPath,
                queries: {}
            }

            const { struct } = await FlowMCP.executeResource( {
                resourceDefinition,
                queryName: 'runSql',
                userParams: { sql: "INSERT INTO tokens VALUES ('USDC', 'USD Coin', 6)" },
                handlerMap: {}
            } )

            const backups = readdirSync( dirname( fileDbPath ) )
                .filter( ( entry ) => /\.backup-001-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z$/.test( entry ) )

            expect( struct[ 'status' ] ).toBe( true )
            expect( existsSync( `${fileDbPath}.bak` ) ).toBe( false )
            expect( backups.length ).toBe( 1 )
        } )
    } )


    // Memo 152 / PRD-010, F-04 — the facade grading mindestcontract (verbatim from
    // flowmcp-grading DataPretest mock): fetch, executeResource, resolveSharedLists,
    // createHandlers — each with at least one positive test against the v4 facade.
    describe( 'F-04 — grading mindestcontract methods', () => {
        test( 'fetch executes a mocked handler and returns a struct', async () => {
            const main = {
                namespace: 'facadefetch',
                root: 'https://api.example.com',
                tools: { getThing: { method: 'GET', path: '/thing', description: 'd', parameters: [] } }
            }
            const handlerMap = {
                getThing: { executeRequest: async ( { struct } ) => ( { struct, response: { ok: true } } ) }
            }

            const struct = await FlowMCP.fetch( {
                main, handlerMap, userParams: {}, serverParams: {}, timeout: 5000, routeName: 'getThing'
            } )

            expect( struct[ 'status' ] ).toBe( true )
            expect( struct[ 'data' ] ).toEqual( { ok: true } )
        } )


        test( 'fetch shows the home directory as ~ in messages and data (answers reach a model)', async () => {
            const main = {
                namespace: 'facadehome',
                root: 'https://api.example.com',
                tools: { getThing: { method: 'GET', path: '/thing', description: 'd', parameters: [] } }
            }
            const home = homedir()
            const handlerMap = {
                getThing: {
                    executeRequest: async ( { struct } ) => {
                        struct[ 'messages' ].push( `X-001: cannot open ${ home }/data/x.db` )

                        return { struct, response: { file: `${ home }/data/x.db` } }
                    }
                }
            }

            const struct = await FlowMCP.fetch( { main, handlerMap, userParams: {}, serverParams: {}, timeout: 5000, routeName: 'getThing' } )

            expect( struct[ 'messages' ] ).toEqual( [ 'X-001: cannot open ~/data/x.db' ] )
            expect( struct[ 'data' ] ).toEqual( { file: '~/data/x.db' } )
            expect( JSON.stringify( struct ).includes( home ) ).toBe( false )
        } )


        test( 'resolveSharedLists returns an empty object for no refs', async () => {
            const { sharedLists } = await FlowMCP.resolveSharedLists( {
                sharedListRefs: [],
                listsDir: null
            } )

            expect( sharedLists ).toEqual( {} )
        } )


        test( 'createHandlers wires a route handler map', () => {
            const { handlerMap } = FlowMCP.createHandlers( {
                handlersFn: () => ( { getThing: { postRequest: async ( { struct } ) => ( { struct } ) } } ),
                sharedLists: {},
                libraries: {},
                routeNames: [ 'getThing' ],
                resources: {}
            } )

            expect( handlerMap[ 'getThing' ] ).toBeDefined()
            expect( typeof handlerMap[ 'getThing' ][ 'postRequest' ] ).toBe( 'function' )
        } )


        test( 'executeResource is exercised above (A-03/A-04)', () => {
            expect( typeof FlowMCP.executeResource ).toBe( 'function' )
        } )
    } )


    describe( 'messages reach the caller in both states', () => {
        const main = {
            namespace: 'facadenotes',
            root: 'https://api.example.com',
            tools: { getThing: { method: 'GET', path: '/thing', description: 'd', parameters: [] } }
        }
        const handlersFn = ( { environmentManager } ) => {
            const config = {
                errorCodes: {
                    'FACADENOTES-001': { severity: 'INFO', message: 'nothing matched' },
                    'FACADENOTES-002': { severity: 'WARNING', message: 'value passed on as given', detail: " '{value}'" }
                },
                resources: {},
                settings: {}
            }
            const { errorManager } = environmentManager.createManagers( { config } )

            return {
                getThing: {
                    executeRequest: async ( { struct } ) => {
                        errorManager.raise( { struct, code: 'FACADENOTES-001' } )
                        errorManager.raise( { struct, code: 'FACADENOTES-002', values: { value: 'Foo' } } )
                        struct.data = { ok: true }

                        return { struct }
                    }
                }
            }
        }
        const expectedMessages = [ 'FACADENOTES-001: nothing matched', "FACADENOTES-002: value passed on as given 'Foo'" ]
        const { handlerMap } = FlowMCP.createHandlers( {
            handlersFn, main, sharedLists: {}, libraries: {}, routeNames: [ 'getThing' ], resources: {}, resourcesFolder: tmpdir()
        } )


        test( 'fetch keeps INFO and WARNING messages of a successful call', async () => {
            const struct = await FlowMCP.fetch( { main, handlerMap, userParams: {}, serverParams: {}, timeout: 5000, routeName: 'getThing' } )

            expect( struct[ 'status' ] ).toBe( true )
            expect( struct[ 'messages' ] ).toEqual( expectedMessages )
            expect( struct[ 'data' ] ).toEqual( { ok: true } )
        } )


        test( 'the prepareServerTool function returns the messages of a successful call', async () => {
            const { func } = FlowMCP.prepareServerTool( { main, handlerMap, serverParams: {}, timeout: 5000, routeName: 'getThing' } )
            const { status, messages, data } = await func( {} )

            expect( status ).toBe( true )
            expect( messages ).toEqual( expectedMessages )
            expect( data ).toEqual( { ok: true } )
        } )


        test( 'prepareServerTool refuses a missing timeout at once (no default)', () => {
            expect( () => FlowMCP.prepareServerTool( { main, handlerMap, serverParams: {}, routeName: 'getThing' } ) )
                .toThrow( "FlowMCP.prepareServerTool: 'timeout' is required (no default)" )
        } )


        test( 'formatToolResult puts the data first and the messages second on success', async () => {
            const { func } = FlowMCP.prepareServerTool( { main, handlerMap, serverParams: {}, timeout: 5000, routeName: 'getThing' } )
            const { content, isError } = FlowMCP.formatToolResult( await func( {} ) )

            expect( isError ).toBe( false )
            expect( content ).toEqual( [
                { type: 'text', text: '{"ok":true}' },
                { type: 'text', text: JSON.stringify( { messages: expectedMessages } ) }
            ] )
        } )


        test( 'formatToolResult returns only the data block when there are no messages', () => {
            const { content, isError } = FlowMCP.formatToolResult( { status: true, messages: [], dataAsString: '{"ok":true}' } )

            expect( isError ).toBe( false )
            expect( content ).toEqual( [ { type: 'text', text: '{"ok":true}' } ] )
        } )


        test( 'formatToolResult returns the messages and isError on failure', () => {
            const messages = [ 'FACADENOTES-003: upstream answered HTTP 502' ]
            const { content, isError } = FlowMCP.formatToolResult( { status: false, messages, dataAsString: null } )

            expect( isError ).toBe( true )
            expect( content ).toEqual( [ { type: 'text', text: JSON.stringify( { messages } ) } ] )
        } )
    } )


    // Memo 152 / PRD-010, F-01 — nucleus ported from tests/v2/v2-resource-db-init
    // (initializeResourceDbs regression #85), now against the v4 facade.
    describe( 'initializeResourceDbs (regression #85)', () => {
        test( 'does not throw when called through the public wrapper', async () => {
            const result = await FlowMCP
                .initializeResourceDbs( { resources: {}, schemaRef: 'regression-85' } )

            expect( result ).toBeDefined()
        } )


        test( 'ignores non-sqlite resources without touching any connection', async () => {
            const resources = {
                someDoc: { source: 'markdown', origin: 'project', name: 'doc.md' }
            }

            const result = await FlowMCP
                .initializeResourceDbs( { resources, schemaRef: 'regression-85-non-sqlite' } )

            expect( result ).toBeDefined()
        } )
    } )
} )
