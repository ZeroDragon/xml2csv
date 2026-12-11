const https = require('node:https')
const http = require('node:http')
const { XMLParser } = require('fast-xml-parser')
const Papa = require('papaparse')
const { readFileSync, writeFileSync } = require('node:fs')
const [,, url, output] = process.argv

const URI = url || 'PATH_AL_XML'
const OUTPUT = output || './salida.csv'

const getXML = (url, redirects = 5) => {
  if (!/^https?:\/\//.test(url)) {
    console.log('reading', url)
    return Promise.resolve().then(() => readFileSync(url, 'utf8'))
  }
  console.log('downloading', url)
  const p = new Promise((resolve, reject) => {
    const data = []
    let protocol = http
    if (url.includes('https://')) protocol = https
    const req = protocol.request(new URL(url), res => {
      const { statusCode, headers } = res
      if (statusCode >= 300 && statusCode < 400 && headers.location && redirects > 0) {
        res.resume()
        resolve(getXML(new URL(headers.location, url).href, redirects - 1))
        return
      }
      if (statusCode < 200 || statusCode >= 300) {
        res.resume()
        reject(new Error(`HTTP ${statusCode} al descargar ${url}`))
        return
      }
      res.setEncoding('utf8')
      res.on('data', chunk => {data.push(chunk)})
      res.on('end', () => {resolve(data.join(''))})
    })
    req.on('error', error => {reject(error)})
    req.end()
  })
  return p
}

// Elige el arreglo de objetos menos profundo; si hay varios al mismo nivel, el
// que tenga más elementos. Así un <link> repetido no gana a los <entry>.
const findArray = input => {
  let level = [input]
  while (level.length) {
    let best = null
    const next = []
    for (const node of level) {
      if (typeof node !== 'object' || node === null) continue
      for (const value of Object.values(node)) {
        if (Array.isArray(value)) {
          const isRows = value.some(item => typeof item === 'object' && item !== null)
          if (isRows && (!best || value.length > best.length)) best = value
          next.push(...value)
        } else {
          next.push(value)
        }
      }
    }
    if (best) return best
    level = next
  }
  return null
}

// fast-xml-parser solo crea arreglos para elementos repetidos; con esto un feed
// RSS/Atom de un solo <item>/<entry> también da una fila.
const alwaysArray = ['item', 'entry']

getXML(URI)
  .then(xml => {
    console.log('done downloading')
    const headers = {}
    const parser = new XMLParser({ isArray: name => alwaysArray.includes(name) })
    const parsed = parser.parse(xml)
    const array = findArray(parsed)
    if (!array) {
      throw new Error('No se encontró un arreglo de elementos en el XML (se necesitan elementos repetidos, ej. varios <entry>)')
    }
    array.forEach(item => {
      Object.keys(item).forEach(key => {
        headers[key] = 1
      })
    })
    array.forEach(item => {
      for (const key in item) {
        item[key] = JSON.stringify(item[key])
      }
    })
    const csv = Papa.unparse({
      fields: Object.keys(headers),
      data: array
    })
    writeFileSync(OUTPUT, csv)
    console.log('=> Done')
  })
  .catch(error => {
    console.error(error.message)
    process.exitCode = 1
  })
