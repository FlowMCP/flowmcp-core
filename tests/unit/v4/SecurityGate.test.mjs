import { describe, test, expect } from '@jest/globals'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Pipeline } from '../../../src/v4/task/Pipeline.mjs'
import { SchemaLoader } from '../../../src/v4/task/SchemaLoader.mjs'
import { FlowMCP } from '../../../src/v4/index.mjs'


const __filename = fileURLToPath( import.meta.url )
const __dirname = dirname( __filename )
const fixturesDir = join( __dirname, 'fixtures', 'security' )
const forbiddenFixture = join( fixturesDir, 'top-level-import-schema.mjs' )
const cleanFixture = join( fixturesDir, 'clean-schema.mjs' )
const sideEffectFixture = join( fixturesDir, 'import-with-side-effect-schema.mjs' )
const memberImportFixture = join( fixturesDir, 'member-import-schema.mjs' )


describe( 'v4 security gate — every load path scans before import()', () => {
    describe( 'E-01 — SecurityScanner on the v4 surface', () => {
        test( 'FlowMCP.scanSecurity flags a forbidden top-level import', async () => {
            const { status, messages } = await FlowMCP.scanSecurity( { filePath: forbiddenFixture } )

            expect( status ).toBe( false )
            expect( messages.some( ( m ) => m.includes( 'SEC001' ) ) ).toBe( true )
        } )


        test( 'FlowMCP.scanSecurity passes a clean schema', async () => {
            const { status, messages } = await FlowMCP.scanSecurity( { filePath: cleanFixture } )

            expect( status ).toBe( true )
            expect( messages ).toEqual( [] )
        } )


        test( 'FlowMCP.scanSecurity cannot be switched off by a skipScan flag', async () => {
            const { status } = await FlowMCP.scanSecurity( { filePath: forbiddenFixture, skipScan: true } )

            expect( status ).toBe( false )
        } )
    } )


    describe( 'E-02 — fetch on the v4 surface', () => {
        test( 'FlowMCP.fetch executes a mocked handler and returns a struct', async () => {
            const main = {
                namespace: 'fetchtest',
                root: 'https://api.example.com',
                tools: {
                    getThing: { method: 'GET', path: '/thing', description: 'd', parameters: [] }
                }
            }
            const handlerMap = {
                getThing: {
                    executeRequest: async ( { struct } ) => ( { struct, response: { ok: true } } )
                }
            }

            const struct = await FlowMCP.fetch( {
                main,
                handlerMap,
                userParams: {},
                serverParams: {},
                timeout: 5000,
                routeName: 'getThing'
            } )

            expect( struct[ 'status' ] ).toBe( true )
            expect( struct[ 'data' ] ).toEqual( { ok: true } )
        } )
    } )


    describe( 'E-03 — Pipeline.load scans on every load', () => {
        test( 'default load rejects a forbidden schema BEFORE import()', async () => {
            const result = await Pipeline.load( { filePath: forbiddenFixture } )

            expect( result[ 'status' ] ).toBe( false )
            expect( result[ 'messages' ].some( ( m ) => m.includes( 'SEC001' ) ) ).toBe( true )
            expect( result[ 'main' ] ).toBeNull()
        } )


        test( 'a skipScan flag no longer opens a path around the scan', async () => {
            const result = await Pipeline.load( { filePath: forbiddenFixture, skipScan: true, stages: { scan: false } } )

            expect( result[ 'status' ] ).toBe( false )
            expect( result[ 'messages' ].some( ( m ) => m.includes( 'SEC001' ) ) ).toBe( true )
            expect( result[ 'main' ] ).toBeNull()
        } )


        test( 'a schema calling manager methods named import loads', async () => {
            const result = await Pipeline.load( { filePath: memberImportFixture } )

            expect( result[ 'status' ] ).toBe( true )
            expect( result[ 'main' ][ 'namespace' ] ).toBe( 'memberimport' )
        } )
    } )


    describe( 'E-04 — SchemaLoader.load is the single gate in front of import()', () => {
        test( 'rejects a forbidden schema with the scan messages and never runs its code', async () => {
            const error = await SchemaLoader
                .load( { filePath: sideEffectFixture } )
                .catch( ( err ) => err )

            expect( error ).toBeInstanceOf( Error )
            expect( error.message ).not.toContain( 'FIXTURE-EXECUTED' )
            expect( error.scanMessages.some( ( m ) => m.includes( 'SEC001' ) ) ).toBe( true )
        } )


        test( 'loads a clean schema', async () => {
            const { main } = await SchemaLoader.load( { filePath: cleanFixture } )

            expect( main[ 'namespace' ] ).toBe( 'cleanschema' )
        } )
    } )
} )
