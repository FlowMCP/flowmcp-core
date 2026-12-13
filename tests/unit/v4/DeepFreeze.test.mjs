import { describe, test, expect } from '@jest/globals'

import { DeepFreeze } from '../../../src/v4/task/DeepFreeze.mjs'


describe( 'DeepFreeze', () => {
    describe( 'freeze()', () => {
        test( 'returns the very same reference as { value }', () => {
            const input = { a: 1 }
            const { value } = DeepFreeze.freeze( { value: input } )

            expect( value ).toBe( input )
        } )


        test( 'freezes nested objects', () => {
            const { value } = DeepFreeze.freeze( { value: { a: { b: { c: 1 } } } } )

            expect( Object.isFrozen( value ) ).toBe( true )
            expect( Object.isFrozen( value['a'] ) ).toBe( true )
            expect( Object.isFrozen( value['a']['b'] ) ).toBe( true )
        } )


        test( 'freezes arrays and the objects inside them', () => {
            const { value } = DeepFreeze.freeze( { value: { list: [ { x: 1 }, [ { y: 2 } ] ] } } )

            expect( Object.isFrozen( value['list'] ) ).toBe( true )
            expect( Object.isFrozen( value['list'][ 0 ] ) ).toBe( true )
            expect( Object.isFrozen( value['list'][ 1 ] ) ).toBe( true )
            expect( Object.isFrozen( value['list'][ 1 ][ 0 ] ) ).toBe( true )
        } )


        test( 'freezes a top-level array', () => {
            const { value } = DeepFreeze.freeze( { value: [ { a: 1 } ] } )

            expect( Object.isFrozen( value ) ).toBe( true )
            expect( Object.isFrozen( value[ 0 ] ) ).toBe( true )
        } )


        test( 'throws in strict mode on assignment, push and delete after freezing', () => {
            const { value } = DeepFreeze.freeze( { value: { a: { b: 1 }, list: [ 1 ] } } )

            expect( () => { value['a']['b'] = 2 } ).toThrow( TypeError )
            expect( () => { value['newKey'] = 2 } ).toThrow( TypeError )
            expect( () => { value['list'].push( 2 ) } ).toThrow( TypeError )
            expect( () => { delete value['a'] } ).toThrow( TypeError )
            expect( value['a']['b'] ).toBe( 1 )
        } )


        test( 'does not loop on a direct cycle', () => {
            const input = { name: 'loop' }
            input['self'] = input
            const { value } = DeepFreeze.freeze( { value: input } )

            expect( Object.isFrozen( value ) ).toBe( true )
            expect( value['self'] ).toBe( value )
        } )


        test( 'does not loop on an indirect cycle through array and object', () => {
            const a = { name: 'a', list: [] }
            const b = { name: 'b', parent: a }
            a['list'].push( b )
            const { value } = DeepFreeze.freeze( { value: a } )

            expect( Object.isFrozen( a ) ).toBe( true )
            expect( Object.isFrozen( a['list'] ) ).toBe( true )
            expect( Object.isFrozen( b ) ).toBe( true )
            expect( value['list'][ 0 ]['parent'] ).toBe( a )
        } )


        test( 'freezes a shared reference reachable via two paths', () => {
            const shared = { s: 1 }
            const { value } = DeepFreeze.freeze( { value: { left: shared, right: shared } } )

            expect( Object.isFrozen( shared ) ).toBe( true )
            expect( value['left'] ).toBe( value['right'] )
        } )


        test( 'descends into children of an already frozen parent', () => {
            const child = { c: 1 }
            const parent = Object.freeze( { child } )
            DeepFreeze.freeze( { value: parent } )

            expect( Object.isFrozen( child ) ).toBe( true )
        } )


        test.each( [
            [ 'number', 42 ],
            [ 'zero', 0 ],
            [ 'string', 'text' ],
            [ 'empty string', '' ],
            [ 'boolean', false ],
            [ 'null', null ],
            [ 'undefined', undefined ]
        ] )( 'passes the primitive %s through unchanged', ( _label, input ) => {
            const result = DeepFreeze.freeze( { value: input } )

            expect( Object.keys( result ) ).toEqual( [ 'value' ] )
            expect( result['value'] ).toBe( input )
        } )


        test( 'keeps primitive and null properties of an object intact', () => {
            const { value } = DeepFreeze.freeze( { value: { n: null, u: undefined, s: 'x', k: 3 } } )

            expect( value ).toEqual( { n: null, u: undefined, s: 'x', k: 3 } )
            expect( Object.isFrozen( value ) ).toBe( true )
        } )


        test( 'accepts functions as property values without throwing', () => {
            const handler = () => 1
            const { value } = DeepFreeze.freeze( { value: { handler } } )

            expect( value['handler']() ).toBe( 1 )
            expect( Object.isFrozen( value ) ).toBe( true )
        } )


        test( 'freezes a Map instance itself', () => {
            const { value } = DeepFreeze.freeze( { value: { map: new Map() } } )

            expect( Object.isFrozen( value['map'] ) ).toBe( true )
        } )
    } )
} )
