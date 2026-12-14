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

import { readFile } from 'node:fs/promises'


class SecurityScanner {
    static async scan( { filePath } ) {
        const content = await readFile( filePath, 'utf-8' )
        const { status, messages } = SecurityScanner
            .#scanContent( { content, filePath, profile: 'schema' } )

        return { status, messages }
    }


    static scanString( { content, filePath = '<string>' } ) {
        const { status, messages } = SecurityScanner
            .#scanContent( { content, filePath, profile: 'schema' } )

        return { status, messages }
    }


    // Shared list files are pure data and get the stricter list scan (SEC200-SEC204):
    // no function definition, no arrow, no async/await, no template expression, and none
    // of the schema patterns (reported as SEC204 with the schema code in the message).
    static async scanList( { filePath } ) {
        const content = await readFile( filePath, 'utf-8' )
        const { status, messages } = SecurityScanner
            .#scanContent( { content, filePath, profile: 'list' } )

        return { status, messages }
    }


    static scanListString( { content, filePath = '<string>' } ) {
        const { status, messages } = SecurityScanner
            .#scanContent( { content, filePath, profile: 'list' } )

        return { status, messages }
    }


    static #scanContent( { content, filePath, profile } ) {
        const messages = []
        const { patterns } = SecurityScanner.#getForbiddenPatterns()
        const { listPatterns } = SecurityScanner.#getListPatterns()
        const isList = profile === 'list'

        // Memo 152 / PRD-022 (E-06): match on comment-/string-stripped code only. The
        // pre-hardening substring matcher flagged 30/550 real schemas at the private gate,
        // nearly all of them false positives: 'fs.'/'global.' inside URL strings
        // (gbfs.api.ridedott.com, global.api.flixbus.com), the 'import ' substring inside
        // description strings (wto.mjs) and the '// Import:' doc-comment convention. Blanking
        // comment/string CONTENT (newlines preserved) leaves only true code violations.
        const { stripped, templateExpressionLines } = SecurityScanner
            .#stripCommentsAndStrings( { content } )
        const lines = stripped.split( '\n' )

        lines
            .forEach( ( line, index ) => {
                const lineNumber = index + 1
                const trimmed = line.trim()

                // Secondary guard (kept from the pre-hardening scanner): a stripped line
                // that still reads like a comment continuation ('//', '*', '/*') is a
                // JSDoc artifact, never code. The strip above is the primary defense; this
                // preserves the established comment-skip contract (SecurityScanner tests).
                if( trimmed.startsWith( '//' ) || trimmed.startsWith( '*' ) || trimmed.startsWith( '/*' ) ) {
                    return
                }

                patterns
                    .forEach( ( { matcher, code, label } ) => {
                        if( !SecurityScanner.#matches( { matcher, line } ) ) {
                            return
                        }

                        const message = isList
                            ? `SEC204 ${filePath}: Forbidden pattern "${label}" (${code}) found in shared list at line ${lineNumber}`
                            : `${code} ${filePath}: Forbidden pattern "${label}" found at line ${lineNumber}`
                        messages.push( message )
                    } )

                if( !isList ) {
                    return
                }

                listPatterns
                    .forEach( ( { matcher, code, label } ) => {
                        if( SecurityScanner.#matches( { matcher, line } ) ) {
                            messages.push( `${code} ${filePath}: ${label} found in shared list at line ${lineNumber}` )
                        }
                    } )
            } )

        if( isList ) {
            templateExpressionLines
                .forEach( ( lineNumber ) => {
                    messages.push( `SEC203 ${filePath}: Template literal with expression found in shared list at line ${lineNumber}` )
                } )
        }

        const status = messages.length === 0

        return { status, messages }
    }


    static #matches( { matcher, line } ) {
        const hit = typeof matcher === 'string'
            ? line.includes( matcher )
            : matcher.test( line )

        return hit
    }


    static #stripCommentsAndStrings( { content } ) {
        // Char-scanner (Memo 152 / PRD-022, E-06): blank the CONTENT of line comments,
        // block comments and string literals ('...', "...", `...`) to spaces so the
        // forbidden-pattern match only ever sees real code. Newlines are preserved so
        // reported line numbers stay accurate. Implemented as a single Array.reduce over
        // the characters (no for/while per house style); `prev` carries the previous char
        // to recognise the two-char tokens // /* */ and unescaped closing quotes.
        //
        // A `${...}` expression inside a template literal is CODE and stays visible to the
        // match: blanking it with the template would let `${ await import( 'x' ) }` run
        // unseen. `stack` holds one open-brace counter per template expression we are
        // inside (nested templates push again); the `}` that closes the expression returns
        // to template mode. `templateExpressionLines` records where expressions start
        // (the list scan rejects them, SEC203).
        // Known, documented limit: a string closed right after an escaped backslash
        // ("\\") stays open one char longer — it can only HIDE code, never flag clean code.
        const chars = Array.from( content )

        const finalState = chars
            .reduce( ( state, ch ) => {
                const { mode, out, prev, stack, templateExpressionLines } = state
                const line = ch === '\n' ? state[ 'line' ] + 1 : state[ 'line' ]
                const next = ( nextMode, nextPrev ) => ( { mode: nextMode, out, prev: nextPrev, stack, line, templateExpressionLines } )

                if( mode === 'code' ) {
                    if( prev === '/' && ch === '/' ) {
                        out[ out.length - 1 ] = ' '
                        out.push( ' ' )

                        return next( 'line', ch )
                    }

                    if( prev === '/' && ch === '*' ) {
                        out[ out.length - 1 ] = ' '
                        out.push( ' ' )

                        return next( 'block', ch )
                    }

                    if( ch === '\'' ) { out.push( ' ' ); return next( 'sq', ch ) }
                    if( ch === '"' ) { out.push( ' ' ); return next( 'dq', ch ) }
                    if( ch === '`' ) { out.push( ' ' ); return next( 'tpl', ch ) }

                    if( stack.length > 0 && ch === '{' ) {
                        stack[ stack.length - 1 ] = stack[ stack.length - 1 ] + 1
                    }

                    if( stack.length > 0 && ch === '}' ) {
                        if( stack[ stack.length - 1 ] === 0 ) {
                            stack.pop()
                            out.push( ' ' )

                            return next( 'tpl', ' ' )
                        }

                        stack[ stack.length - 1 ] = stack[ stack.length - 1 ] - 1
                    }

                    out.push( ch )

                    return next( 'code', ch )
                }

                if( mode === 'line' ) {
                    if( ch === '\n' ) { out.push( '\n' ); return next( 'code', ch ) }

                    out.push( ' ' )

                    return next( 'line', ch )
                }

                if( mode === 'block' ) {
                    if( prev === '*' && ch === '/' ) { out.push( ' ' ); return next( 'code', ' ' ) }

                    out.push( ch === '\n' ? '\n' : ' ' )

                    return next( 'block', ch )
                }

                if( mode === 'tpl' && prev === '$' && ch === '{' ) {
                    stack.push( 0 )
                    templateExpressionLines.push( line )
                    out.push( ' ' )

                    return next( 'code', ' ' )
                }

                // string modes sq / dq / tpl — close on the matching, unescaped quote
                const quote = mode === 'sq' ? '\'' : ( mode === 'dq' ? '"' : '`' )

                if( prev !== '\\' && ch === quote ) { out.push( ' ' ); return next( 'code', ch ) }

                out.push( ch === '\n' ? '\n' : ' ' )

                return next( mode, ch )
            }, { mode: 'code', out: [], prev: '', stack: [], line: 1, templateExpressionLines: [] } )

        const stripped = finalState[ 'out' ].join( '' )
        const { templateExpressionLines } = finalState

        return { stripped, templateExpressionLines }
    }


    static #getListPatterns() {
        const listPatterns = [
            { matcher: /\bfunction\b/,       code: 'SEC200', label: 'Function definition' },
            { matcher: '=>',                 code: 'SEC201', label: 'Arrow function' },
            { matcher: /\b(async|await)\b/,  code: 'SEC202', label: 'Async/await keyword' }
        ]

        return { listPatterns }
    }


    static #getForbiddenPatterns() {
        const patterns = [
            // Static AND dynamic import: the word-boundary regex catches `import x from`,
            // `import {`, `import *`, `import(` and `import.meta` alike. A member named
            // `import` after a dot (`settingsManager.import()`, `?.import`) is a method call,
            // never the import keyword, and stays allowed. No global flag => .test() is
            // stateless per line.
            { matcher: /(?<!\.\s*)\bimport\b/, code: 'SEC001', label: 'import' },
            { matcher: 'require(',      code: 'SEC002', label: 'require' },
            { matcher: 'eval(',         code: 'SEC003', label: 'eval' },
            { matcher: ' Function(',    code: 'SEC004', label: 'Function constructor' },
            { matcher: 'new Function',  code: 'SEC005', label: 'new Function' },
            { matcher: '(Function(',    code: 'SEC004', label: 'Function constructor' },
            // process access — dotted AND computed member (148 A' aliased/computed class:
            // process['env'] must be caught the same as process.env).
            { matcher: 'process.',      code: 'SEC006', label: 'process access' },
            { matcher: 'process[',      code: 'SEC006', label: 'process access (computed)' },
            { matcher: 'child_process',  code: 'SEC007', label: 'child_process' },
            { matcher: 'fs.',           code: 'SEC008', label: 'filesystem access' },
            { matcher: 'node:fs',       code: 'SEC009', label: 'node:fs' },
            { matcher: 'fs/promises',    code: 'SEC010', label: 'fs/promises' },
            { matcher: 'globalThis.',    code: 'SEC011', label: 'globalThis' },
            { matcher: 'globalThis[',    code: 'SEC011', label: 'globalThis (computed)' },
            { matcher: 'global.',       code: 'SEC012', label: 'global scope' },
            { matcher: 'global[',       code: 'SEC012', label: 'global scope (computed)' },
            { matcher: '__dirname',     code: 'SEC013', label: '__dirname' },
            { matcher: '__filename',    code: 'SEC014', label: '__filename' }
            // setTimeout / setInterval REMOVED (Memo 152 / PRD-022, E-06): they are timing
            // primitives (rate-limit sleeps / abort timers), not a code-execution / import /
            // fs / process escape vector. The 2026-07-10 impact scan found 15 legitimate
            // rate-limit uses (taapi/indicators-part1.mjs, coingecko/*, etherscan/*, …) and
            // zero abuse — keeping them forbidden rejected real, valid schema styles at the
            // private gate. SEC015/SEC016 codes are retired with them.
        ]

        return { patterns }
    }
}


export { SecurityScanner }
