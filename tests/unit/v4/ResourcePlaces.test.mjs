import { describe, test, expect, beforeEach, afterAll } from '@jest/globals'
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import Database from 'better-sqlite3'
import { ResourcePlaces } from '../../../src/v4/task/ResourcePlaces.mjs'
import { ResourceDatabaseManager } from '../../../src/v4/task/ResourceDatabaseManager.mjs'


const root = mkdtempSync( join( tmpdir(), 'flowmcp-places-' ) )
const home = join( root, 'home' )
const cwd = join( root, 'work' )


describe( 'ResourcePlaces — the host decides every place', () => {
    beforeEach( () => {
        ResourcePlaces.clear()
    } )


    afterAll( () => {
        ResourcePlaces.clear()
    } )


    test( 'set refuses relative or missing places with RES046', () => {
        expect( ResourcePlaces.set( { home: 'relative', cwd } ).error.startsWith( 'RES046' ) ).toBe( true )
        expect( ResourcePlaces.set( { home, cwd: undefined } ).error.startsWith( 'RES046' ) ).toBe( true )
    } )


    test( 'without places, project and global resources fail with RES046 instead of using process.cwd or the real home', () => {
        const project = ResourcePlaces.resolve( { origin: 'project', name: 'x.db', basisFolder: 'flowmcp' } )
        const global = ResourcePlaces.resolve( { origin: 'global', name: 'x.db', basisFolder: 'flowmcp' } )
        const relative = ResourcePlaces.resolve( { database: 'x.db' } )
        const tilde = ResourcePlaces.resolve( { database: '~/x.db' } )

        expect( [ project, global, relative, tilde ].every( ( item ) => item.resolvedPath === null && item.error.startsWith( 'RES046' ) ) ).toBe( true )
    } )


    test( 'with places, every origin resolves below the given folders', () => {
        ResourcePlaces.set( { home, cwd } )

        expect( ResourcePlaces.resolve( { origin: 'project', name: 'x.db', basisFolder: 'flowmcp' } ).resolvedPath ).toBe( join( cwd, '.flowmcp', 'resources', 'x.db' ) )
        expect( ResourcePlaces.resolve( { origin: 'global', name: 'x.db', basisFolder: 'flowmcp' } ).resolvedPath ).toBe( join( home, '.flowmcp', 'resources', 'x.db' ) )
        expect( ResourcePlaces.resolve( { database: '~/data/x.db' } ).resolvedPath ).toBe( join( home, 'data', 'x.db' ) )
        expect( ResourcePlaces.resolve( { database: 'x.db' } ).resolvedPath ).toBe( join( cwd, 'x.db' ) )
        expect( ResourcePlaces.resolve( { database: '/abs/x.db' } ).resolvedPath ).toBe( '/abs/x.db' )
    } )


    test( 'inline needs an absolute schema folder; unknown origin is RES026, no fallback path', () => {
        ResourcePlaces.set( { home, cwd } )

        expect( ResourcePlaces.resolve( { origin: 'inline', name: 'x.db' } ).error.startsWith( 'RES046' ) ).toBe( true )
        expect( ResourcePlaces.resolve( { origin: 'nowhere', name: 'x.db' } ).error.startsWith( 'RES026' ) ).toBe( true )
    } )
} )


describe( 'ResourceDatabaseManager — never creates, never overwrites', () => {
    test( 'a missing file-based database is reported with RES033 and not created', () => {
        const missing = join( root, 'missing.db' )
        const { db, error } = ResourceDatabaseManager.openTransient( { database: missing, mode: 'file-based' } )

        expect( db ).toBe( null )
        expect( error.startsWith( 'RES033' ) ).toBe( true )
        expect( existsSync( missing ) ).toBe( false )
        expect( existsSync( `${missing}-wal` ) ).toBe( false )
    } )


    test( 'backups carry number and time, are created exclusively and never overwrite an older one', () => {
        const databasePath = join( root, 'items.db' )
        const seed = new Database( databasePath )
        seed.exec( 'CREATE TABLE items (name TEXT)' )
        seed.close()
        const older = `${databasePath}.backup-001-2026-01-01T00-00-00Z`
        writeFileSync( older, 'older backup' )
        const { created, backupPath, error } = ResourceDatabaseManager.createBackupIfNeeded( { databasePath } )

        expect( error ).toBe( null )
        expect( created ).toBe( true )
        expect( /\.backup-002-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z$/.test( backupPath ) ).toBe( true )
        expect( readFileSync( older, 'utf8' ) ).toBe( 'older backup' )
        expect( readdirSync( root ).some( ( entry ) => entry.endsWith( '.bak' ) ) ).toBe( false )
    } )


    test( 'backup of a missing database is RES033 and nothing is written', () => {
        const { created, error } = ResourceDatabaseManager.createBackupIfNeeded( { databasePath: join( root, 'gone.db' ) } )

        expect( created ).toBe( false )
        expect( error.startsWith( 'RES033' ) ).toBe( true )
    } )
} )
