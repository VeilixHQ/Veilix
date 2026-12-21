type CborValue = number | bigint | string | boolean | null | undefined | Uint8Array | CborValue[] | Map<CborValue, CborValue>

class CborReader {
  private offset = 0

  constructor(private readonly bytes: Uint8Array) {}

  private byte(): number {
    if (this.offset >= this.bytes.length) throw new Error('cbor')
    return this.bytes[this.offset++]
  }

  private take(length: number): Uint8Array {
    if (length < 0 || this.offset + length > this.bytes.length) throw new Error('cbor')
    const slice = this.bytes.subarray(this.offset, this.offset + length)
    this.offset += length
    return slice
  }

  private argument(info: number): number {
    if (info < 24) return info
    if (info === 24) return this.byte()
    if (info === 25) return (this.byte() << 8) | this.byte()
    if (info === 26) return ((this.byte() << 24) >>> 0) + (this.byte() << 16) + (this.byte() << 8) + this.byte()
    if (info === 27) {
      const high = ((this.byte() << 24) >>> 0) + (this.byte() << 16) + (this.byte() << 8) + this.byte()
      const low = ((this.byte() << 24) >>> 0) + (this.byte() << 16) + (this.byte() << 8) + this.byte()
      const value = high * 2 ** 32 + low
      if (!Number.isSafeInteger(value)) throw new Error('cbor')
      return value
    }
    throw new Error('cbor')
  }

  read(depth = 0): CborValue {
    if (depth > 16) throw new Error('cbor')
    const initial = this.byte()
    const major = initial >> 5
    const info = initial & 0x1f
    if (major === 7) {
      if (info === 20) return false
      if (info === 21) return true
      if (info === 22) return null
      if (info === 23) return undefined
      throw new Error('cbor')
    }
    const value = this.argument(info)
    if (major === 0) return value
    if (major === 1) return -1 - value
    if (major === 2) return this.take(value)
    if (major === 3) return new TextDecoder().decode(this.take(value))
    if (major === 4) {
      const items: CborValue[] = []
      for (let i = 0; i < value; i++) items.push(this.read(depth + 1))
      return items
    }
    if (major === 5) {
      const map = new Map<CborValue, CborValue>()
      for (let i = 0; i < value; i++) map.set(this.read(depth + 1), this.read(depth + 1))
      return map
    }
    if (major === 6) return this.read(depth + 1)
    throw new Error('cbor')
  }
}

function derLength(length: number): Uint8Array {
  if (length < 0x80) return Uint8Array.of(length)
  const bytes: number[] = []
  for (let rest = length; rest > 0; rest = Math.floor(rest / 256)) bytes.unshift(rest & 0xff)
  return Uint8Array.of(0x80 | bytes.length, ...bytes)
}

function der(tag: number, ...parts: Uint8Array[]): Uint8Array {
  const content = concat(...parts)
  return concat(Uint8Array.of(tag), derLength(content.length), content)
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

function derInteger(value: Uint8Array): Uint8Array {
  let start = 0
  while (start < value.length - 1 && value[start] === 0) start++
  const trimmed = value.subarray(start)
  return der(0x02, trimmed[0] & 0x80 ? concat(Uint8Array.of(0), trimmed) : trimmed)
}

function hex(value: string): Uint8Array {
  return Uint8Array.from(value.match(/../g) ?? [], pair => parseInt(pair, 16))
}

const EC_P256_PREFIX = hex('3059301306072a8648ce3d020106082a8648ce3d030107034200')
const ED25519_PREFIX = hex('302a300506032b6570032100')
const RSA_ALGORITHM = hex('300d06092a864886f70d0101010500')

function bytesField(key: Map<CborValue, CborValue>, label: number, length?: number): Uint8Array {
  const value = key.get(label)
  if (!(value instanceof Uint8Array) || (length !== undefined && value.length !== length)) throw new Error('cose')
  return value
}

export function coseToSpki(key: Map<CborValue, CborValue>): { publicKey: Uint8Array; algorithm: number } {
  const kty = key.get(1)
  const alg = key.get(3)
  if (typeof alg !== 'number') throw new Error('cose')
  if (kty === 2 && key.get(-1) === 1 && alg === -7) {
    return { publicKey: concat(EC_P256_PREFIX, Uint8Array.of(4), bytesField(key, -2, 32), bytesField(key, -3, 32)), algorithm: alg }
  }
  if (kty === 1 && key.get(-1) === 6 && alg === -8) {
    return { publicKey: concat(ED25519_PREFIX, bytesField(key, -2, 32)), algorithm: alg }
  }
  if (kty === 3 && alg === -257) {
    const rsaKey = der(0x30, derInteger(bytesField(key, -1)), derInteger(bytesField(key, -2)))
    return { publicKey: der(0x30, RSA_ALGORITHM, der(0x03, Uint8Array.of(0), rsaKey)), algorithm: alg }
  }
  throw new Error('cose')
}

export function publicKeyFromAuthenticatorData(authData: Uint8Array): { publicKey: Uint8Array; algorithm: number } {
  if (authData.length < 55 || !(authData[32] & 0x40)) throw new Error('cose')
  const idLength = (authData[53] << 8) | authData[54]
  const start = 55 + idLength
  if (start >= authData.length) throw new Error('cose')
  const key = new CborReader(authData.subarray(start)).read()
  if (!(key instanceof Map)) throw new Error('cose')
  return coseToSpki(key)
}

export function publicKeyFromAttestation(attestationObject: ArrayBuffer): { publicKey: Uint8Array; algorithm: number } {
  const decoded = new CborReader(new Uint8Array(attestationObject)).read()
  if (!(decoded instanceof Map)) throw new Error('cose')
  const authData = decoded.get('authData')
  if (!(authData instanceof Uint8Array)) throw new Error('cose')
  return publicKeyFromAuthenticatorData(authData)
}
