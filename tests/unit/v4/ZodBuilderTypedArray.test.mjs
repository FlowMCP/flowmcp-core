import { describe, it, expect } from '@jest/globals'

import { ZodBuilder } from '../../../src/v4/task/ZodBuilder.mjs'


const buildSchema = ( { key, primitive, options = [] } ) => {
    const route = {
        'method': 'GET',
        'description': 'Typed array test route',
        'path': '/test',
        'parameters': [
            {
                'position': { 'key': key, 'value': '{{USER_PARAM}}', 'location': 'query' },
                'z': { 'primitive': primitive, 'options': options }
            }
        ],
        'tests': []
    }
    const schema = ZodBuilder.getZodSchema( { route } )

    return schema[ key ]
}


describe( 'ZodBuilder typed arrays — element types', () => {
    it( 'array(number()) accepts numbers and rejects numbers written as text', () => {
        const schema = buildSchema( { 'key': 'range', 'primitive': 'array(number())' } )

        expect( schema.safeParse( [ 600 ] )[ 'success' ] ).toBe( true )
        expect( schema.safeParse( [ 13.36, 52.48, -3 ] )[ 'success' ] ).toBe( true )
        expect( schema.safeParse( [ '600' ] )[ 'success' ] ).toBe( false )
        expect( schema.safeParse( '70,90,99' )[ 'success' ] ).toBe( false )
    } )


    it( 'array(string()) accepts text and rejects numbers', () => {
        const schema = buildSchema( { 'key': 'domains', 'primitive': 'array(string())' } )

        expect( schema.safeParse( [ 'example.org', 'example.net' ] )[ 'success' ] ).toBe( true )
        expect( schema.safeParse( [ 1, 2 ] )[ 'success' ] ).toBe( false )
    } )


    it( 'array(boolean()) accepts true and false only', () => {
        const schema = buildSchema( { 'key': 'flags', 'primitive': 'array(boolean())' } )

        expect( schema.safeParse( [ true, false ] )[ 'success' ] ).toBe( true )
        expect( schema.safeParse( [ 'true' ] )[ 'success' ] ).toBe( false )
    } )


    it( 'array(object()) keeps the keys of every element', () => {
        const schema = buildSchema( { 'key': 'to', 'primitive': 'array(object())' } )
        const given = [ { 'lat': 52.5360538, 'lon': 13.4170422 }, { 'lat': 52.5251, 'lon': 13.3694 } ]
        const parsed = schema.safeParse( given )

        expect( parsed[ 'success' ] ).toBe( true )
        expect( parsed[ 'data' ] ).toEqual( given )
        expect( schema.safeParse( [ 'not-an-object' ] )[ 'success' ] ).toBe( false )
    } )


    it( 'array(enum(...)) accepts listed values only', () => {
        const schema = buildSchema( { 'key': 'metrics', 'primitive': 'array(enum(distance,duration))' } )

        expect( schema.safeParse( [ 'distance', 'duration' ] )[ 'success' ] ).toBe( true )
        expect( schema.safeParse( [ 'speed' ] )[ 'success' ] ).toBe( false )
    } )


    it( 'array(array(number())) accepts a list of coordinate pairs', () => {
        const schema = buildSchema( { 'key': 'coordinates', 'primitive': 'array(array(number()))' } )

        expect( schema.safeParse( [ [ 13.38886, 52.517037 ], [ 11.575382, 48.137154 ] ] )[ 'success' ] ).toBe( true )
        expect( schema.safeParse( [ [ '13.38886', '52.517037' ] ] )[ 'success' ] ).toBe( false )
        expect( schema.safeParse( [ 13.38886, 52.517037 ] )[ 'success' ] ).toBe( false )
    } )
} )


describe( 'ZodBuilder typed arrays — options', () => {
    it( 'length() counts the elements of the list', () => {
        const schema = buildSchema( { 'key': 'bbox', 'primitive': 'array(number())', 'options': [ 'length(4)' ] } )

        expect( schema.safeParse( [ 13.088, 52.338, 13.761, 52.675 ] )[ 'success' ] ).toBe( true )
        expect( schema.safeParse( [ 13.088, 52.338, 13.761 ] )[ 'success' ] ).toBe( false )
    } )


    it( 'min() and max() count the elements of the list', () => {
        const schema = buildSchema( { 'key': 'domains', 'primitive': 'array(string())', 'options': [ 'min(2)', 'max(3)' ] } )

        expect( schema.safeParse( [ 'a.org' ] )[ 'success' ] ).toBe( false )
        expect( schema.safeParse( [ 'a.org', 'b.org' ] )[ 'success' ] ).toBe( true )
        expect( schema.safeParse( [ 'a.org', 'b.org', 'c.org', 'd.org' ] )[ 'success' ] ).toBe( false )
    } )


    it( 'reads the default as a JSON list', () => {
        const schema = buildSchema( { 'key': 'metrics', 'primitive': 'array(enum(distance,duration))', 'options': [ 'optional()', 'default(["distance"])' ] } )

        expect( schema.parse( undefined ) ).toEqual( [ 'distance' ] )
        expect( schema.parse( [ 'duration' ] ) ).toEqual( [ 'duration' ] )
    } )


    it( 'reads a number default as numbers', () => {
        const schema = buildSchema( { 'key': 'range', 'primitive': 'array(number())', 'options': [ 'default([600, 1200])' ] } )

        expect( schema.parse( undefined ) ).toEqual( [ 600, 1200 ] )
    } )
} )


describe( 'ZodBuilder typed arrays — refused forms', () => {
    it( 'throws on an unknown element type', () => {
        expect( () => buildSchema( { 'key': 'ids', 'primitive': 'array(integer())' } ) ).toThrow( 'Invalid array element type' )
    } )


    it( 'throws on lists nested deeper than two levels', () => {
        expect( () => buildSchema( { 'key': 'cube', 'primitive': 'array(array(array(number())))' } ) ).toThrow( 'at most 2 levels deep' )
    } )


    it( 'throws on an empty enum value inside the list', () => {
        expect( () => buildSchema( { 'key': 'ids', 'primitive': 'array(enum(a,,b))' } ) ).toThrow( 'empty value' )
    } )


    it( 'throws on a default that is not a JSON list', () => {
        expect( () => buildSchema( { 'key': 'range', 'primitive': 'array(number())', 'options': [ 'default(600)' ] } ) ).toThrow( 'Invalid default for a typed array' )
    } )


    it( 'throws on a default that does not fit the element type', () => {
        expect( () => buildSchema( { 'key': 'range', 'primitive': 'array(number())', 'options': [ 'default(["600"])' ] } ) ).toThrow( 'Invalid default for a typed array' )
    } )
} )


describe( 'ZodBuilder typed arrays — bare array() is unchanged', () => {
    // The opt-in form must not change schemas that write array() without an element type.
    it( 'still reads a bare array() as a list of strings', () => {
        const schema = buildSchema( { 'key': 'items', 'primitive': 'array()' } )

        expect( schema.safeParse( [ 'a', 'b' ] )[ 'success' ] ).toBe( true )
        expect( schema.safeParse( [ 1, 2, 3 ] )[ 'success' ] ).toBe( false )
    } )


    it( 'still reads the default of a bare array() as before', () => {
        const schema = buildSchema( { 'key': 'engines', 'primitive': 'array()', 'options': [ 'default(["ofac"])' ] } )

        expect( schema.parse( undefined ) ).toBe( '["ofac"]' )
    } )
} )
