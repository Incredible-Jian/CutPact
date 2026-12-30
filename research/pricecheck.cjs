/** Test the actual browser modules in Node, on the same rows as the Python parser. */
const { buildSync } = require('../web/node_modules/esbuild')
const path = require('node:path')
const fs = require('node:fs')
const result = buildSync({
  stdin: {
    contents: "export {draftBrief} from './src/quick/brief'; export {amounts} from './src/quick/money'",
    resolveDir: path.resolve(process.argv[2], 'web'),
  },
  nodePaths: [path.join(__dirname, '../web/node_modules')],
  bundle: true,
  format: 'cjs',
  target: 'node22',
  write: false,
})
const mod = { exports: {} }
new Function('module', result.outputFiles[0].text)(mod)
const { draftBrief, amounts } = mod.exports
const rows = JSON.parse(fs.readFileSync(0, 'utf8')).map((text) => {
  const offers = draftBrief(text, false)
    .filter((v) => v.field === 'price')
    .map((b) => Math.round(Number(b.values[0]) * 100))
  const direct = amounts(text)
    .filter((a) => !a.context)
    .map((a) => a.cents)
  return [offers, direct]
})
process.stdout.write(JSON.stringify(rows))
