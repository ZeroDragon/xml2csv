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

const findArray = input => {
  if (Array.isArray(input)) {
    return input
  }

  if (typeof input === 'object' && input !== null) {
    for (const key in input) {
      const result = findArray(input[key])
      if (Array.isArray(result)) {
        return result
      }
    }
  }

  return null
}

getXML(URI)
  .then(xml => {
    console.log('done downloading')
    const headers = {}
    const parser = new XMLParser()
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
