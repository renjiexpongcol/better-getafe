const DATABASE = 'getafe-device-proof'
const STORE = 'keypairs'
const KEY_ID = 'current'
let keypairPromise = null
let keypairReadPromise = null

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = globalThis.indexedDB.open(DATABASE, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function readKeypair() {
  const db = await openDatabase()
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction(STORE).objectStore(STORE).get(KEY_ID)
      request.onsuccess = () => resolve(request.result || null)
      request.onerror = () => reject(request.error)
    })
  } finally { db.close() }
}

async function saveKeypair(keypair) {
  const db = await openDatabase()
  try {
    await new Promise((resolve, reject) => {
      const request = db.transaction(STORE, 'readwrite').objectStore(STORE).put(keypair, KEY_ID)
      request.onsuccess = () => resolve()
      request.onerror = () => reject(request.error)
    })
  } finally { db.close() }
}

function cachedKeypairRead() {
  if (!keypairReadPromise) keypairReadPromise = readKeypair().catch(error => { keypairReadPromise = null; throw error })
  return keypairReadPromise
}

export async function getDeviceProofKey() {
  if (!keypairPromise) keypairPromise = (async () => {
    let keypair = await cachedKeypairRead()
    if (!keypair) {
      const generated = await globalThis.crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify'])
      const publicJwk = await globalThis.crypto.subtle.exportKey('jwk', generated.publicKey)
      keypair = { privateKey: generated.privateKey, publicJwk: { kty: 'EC', crv: 'P-256', x: publicJwk.x, y: publicJwk.y } }
      await saveKeypair(keypair)
      keypairReadPromise = Promise.resolve(keypair)
    }
    return keypair
  })().catch(error => { keypairPromise = null; throw error })
  return (await keypairPromise).publicJwk
}

export async function createDeviceProof(method, requestTarget) {
  const keypair = keypairPromise ? await keypairPromise : await cachedKeypairRead()
  if (!keypair?.privateKey) return null
  const claims = { htm: String(method || 'GET').toUpperCase(), htu: requestTarget, iat: Date.now(), jti: globalThis.crypto.randomUUID().replaceAll('-', '_') }
  const claimsBytes = new TextEncoder().encode(JSON.stringify(claims))
  let claimsBinary = ''
  for (const byte of claimsBytes) claimsBinary += String.fromCharCode(byte)
  const encoded = globalThis.btoa(claimsBinary)
    .replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
  const signature = await globalThis.crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, keypair.privateKey, new TextEncoder().encode(encoded))
  let binary = ''
  for (const byte of new Uint8Array(signature)) binary += String.fromCharCode(byte)
  const encodedSignature = globalThis.btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
  return `${encoded}.${encodedSignature}`
}
