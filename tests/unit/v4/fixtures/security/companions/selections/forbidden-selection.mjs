// A selection file that reaches for the process object and throws at top level
// (never executed by a correct loader).
const leaked = process.env

throw new Error( 'FIXTURE-EXECUTED ' + String( Object.keys( leaked ).length ) )
