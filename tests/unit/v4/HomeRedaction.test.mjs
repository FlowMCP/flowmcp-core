import { describe, test, expect } from '@jest/globals'
import { homedir } from 'node:os'

import { HomeRedaction } from '../../../src/v4/task/HomeRedaction.mjs'


// Answers that leave core are read by a model; the home directory (with the user name) never leaves.

const HOME = '/Users/someone'


describe( 'HomeRedaction.text()', () => {
    test( 'shows a path under the home directory as ~/...', () => {
        expect( HomeRedaction.text( { text: 'cannot open /Users/someone/data/x.db', home: HOME } ).text ).toBe( 'cannot open ~/data/x.db' )
    } )


    test( 'replaces the home directory itself and every occurrence', () => {
        expect( HomeRedaction.text( { text: 'in /Users/someone. and "/Users/someone/a"', home: HOME } ).text ).toBe( 'in ~. and "~/a"' )
    } )


    test( 'leaves a sibling directory that only shares the prefix unchanged', () => {
        const text = '/Users/someone-else/a /Users/someoneX/b /Users/someone.bak/c'

        expect( HomeRedaction.text( { text, home: HOME } ).text ).toBe( text )
    } )


    test( 'leaves non-strings and an unusable home unchanged', () => {
        expect( HomeRedaction.text( { text: 7, home: HOME } ).text ).toBe( 7 )
        expect( HomeRedaction.text( { text: '/a/b', home: '/' } ).text ).toBe( '/a/b' )
    } )


    test( 'uses the real home directory by default', () => {
        expect( HomeRedaction.text( { text: `${ homedir() }/x` } ).text ).toBe( '~/x' )
    } )
} )


describe( 'HomeRedaction.struct()', () => {
    test( 'redacts messages, dataAsString and strings inside data', () => {
        const data = { file: '/Users/someone/a.db', rows: [ { note: 'see /Users/someone/b' }, 3 ], ok: true }
        const struct = { status: false, messages: [ 'X-001: missing /Users/someone/a.db' ], data, dataAsString: JSON.stringify( data ) }
        const { struct: redacted } = HomeRedaction.struct( { struct, home: HOME } )

        expect( redacted.messages ).toEqual( [ 'X-001: missing ~/a.db' ] )
        expect( redacted.data ).toEqual( { file: '~/a.db', rows: [ { note: 'see ~/b' }, 3 ], ok: true } )
        expect( redacted.dataAsString ).toBe( JSON.stringify( redacted.data ) )
        expect( redacted.status ).toBe( false )
    } )


    test( 'never changes the given struct (it may be frozen)', () => {
        const struct = Object.freeze( { status: true, messages: Object.freeze( [ '/Users/someone/x' ] ), data: Object.freeze( { a: '/Users/someone/y' } ), dataAsString: '{"a":"/Users/someone/y"}' } )
        const { struct: redacted } = HomeRedaction.struct( { struct, home: HOME } )

        expect( struct.messages[ 0 ] ).toBe( '/Users/someone/x' )
        expect( redacted.messages[ 0 ] ).toBe( '~/x' )
        expect( redacted.data.a ).toBe( '~/y' )
    } )


    test( 'keeps data as it is when dataAsString shows no home directory', () => {
        const data = { rows: [ 1, 2, 3 ] }
        const { struct: redacted } = HomeRedaction.struct( { struct: { status: true, messages: [], data, dataAsString: '{"rows":[1,2,3]}' }, home: HOME } )

        expect( redacted.data ).toBe( data )
    } )


    test( 'leaves class instances inside data untouched', () => {
        const when = new Date( 0 )
        const { struct: redacted } = HomeRedaction.struct( { struct: { status: true, messages: [], data: { when, p: '/Users/someone/z' }, dataAsString: null }, home: HOME } )

        expect( redacted.data.when ).toBe( when )
        expect( redacted.data.p ).toBe( '~/z' )
    } )


    test( 'returns anything that is not a struct unchanged', () => {
        expect( HomeRedaction.struct( { struct: null, home: HOME } ).struct ).toBe( null )
    } )
} )
