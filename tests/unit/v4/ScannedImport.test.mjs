import { describe, test, expect } from '@jest/globals'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ScannedImport } from '../../../src/v4/task/ScannedImport.mjs'
import { SkillLoader } from '../../../src/v4/task/SkillLoader.mjs'
import { PromptLoader } from '../../../src/v4/task/PromptLoader.mjs'
import { SelectionLoader } from '../../../src/v4/task/SelectionLoader.mjs'
import { SharedListResolver } from '../../../src/v4/task/SharedListResolver.mjs'


const __filename = fileURLToPath( import.meta.url )
const __dirname = dirname( __filename )
const companionsDir = join( __dirname, 'fixtures', 'security', 'companions' )
const listsDir = join( companionsDir, 'lists' )


describe( 'ScannedImport — every companion file is scanned before import()', () => {
    describe( 'ScannedImport.load()', () => {
        test( 'rejects an unknown profile instead of guessing one', async () => {
            await expect(
                ScannedImport.load( { filePath: join( listsDir, 'plain-list.mjs' ), profile: undefined } )
            ).rejects.toThrow( 'profile must be one of schema, list' )
        } )


        test( 'imports a clean list with the list profile', async () => {
            const { module } = await ScannedImport
                .load( { filePath: join( listsDir, 'plain-list.mjs' ), profile: 'list' } )

            expect( module[ 'list' ][ 'meta' ][ 'name' ] ).toBe( 'plainList' )
        } )


        test( 'throws with scanMessages and never runs a rejected file', async () => {
            const error = await ScannedImport
                .load( { filePath: join( listsDir, 'arrow-list.mjs' ), profile: 'list' } )
                .catch( ( err ) => err )

            expect( error.message ).not.toContain( 'FIXTURE-EXECUTED' )
            expect( error.scanMessages.some( ( m ) => m.startsWith( 'SEC201' ) ) ).toBe( true )
        } )
    } )


    describe( 'loaders route through the scan', () => {
        test( 'SkillLoader rejects a skill file with a real import', async () => {
            const { status, messages } = await SkillLoader.load( {
                skillDefinitions: { forbidden: { file: 'skills/forbidden-skill.mjs' } },
                schemaDir: companionsDir
            } )

            expect( status ).toBe( false )
            expect( messages[ 0 ] ).toContain( 'SEC001' )
            expect( messages[ 0 ] ).not.toContain( 'FIXTURE-EXECUTED' )
        } )


        test( 'PromptLoader rejects a prompt file with a real import', async () => {
            const { status, messages } = await PromptLoader
                .load( { promptDir: join( companionsDir, 'prompts' ), type: 'provider' } )

            expect( status ).toBe( false )
            expect( messages[ 0 ] ).toContain( 'SEC001' )
            expect( messages[ 0 ] ).not.toContain( 'FIXTURE-EXECUTED' )
        } )


        test( 'SelectionLoader rejects a selection file with process access', async () => {
            const error = await SelectionLoader
                .load( { filePath: join( companionsDir, 'selections', 'forbidden-selection.mjs' ) } )
                .catch( ( err ) => err )

            expect( error.message ).toContain( 'SEC006' )
            expect( error.message ).not.toContain( 'FIXTURE-EXECUTED' )
        } )


        test( 'SharedListResolver applies the stricter list scan', async () => {
            const error = await SharedListResolver
                .resolve( { sharedListRefs: [ { ref: 'arrowList', version: '1.0.0' } ], listsDir } )
                .catch( ( err ) => err )

            expect( error.message ).toContain( 'SEC201' )
            expect( error.message ).not.toContain( 'FIXTURE-EXECUTED' )
        } )


        test( 'SharedListResolver still resolves a plain data list', async () => {
            const { sharedLists } = await SharedListResolver
                .resolve( { sharedListRefs: [ { ref: 'plainList', version: '1.0.0' } ], listsDir } )

            expect( sharedLists[ 'plainList' ].map( ( entry ) => entry[ 'alias' ] ) ).toEqual( [ 'A', 'B' ] )
        } )
    } )
} )
