import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto'
import { Firestore } from '@google-cloud/firestore'

type Connection = { email: string, password: string, calendarIds: string[] }
type Record = { revision: string, sealed: string }

function config () {
  const projectId = process.env.ICLOUD_CALENDAR_STORAGE_PROJECT?.trim()
  const databaseId = process.env.ICLOUD_CALENDAR_STORAGE_DATABASE?.trim()
  const encodedKey = process.env.ICLOUD_CALENDAR_STORAGE_KEY
  if (!projectId || !databaseId || databaseId === '(default)' || !encodedKey || !/^[A-Za-z0-9+/]{43}=$/.test(encodedKey)) return
  const key = Buffer.from(encodedKey, 'base64')
  if (key.length === 32) return { projectId, databaseId, key }
}

export function canKeepICloudConnection () {
  return Boolean(config())
}

let database: Firestore | undefined

export function iCloudVault () {
  const settings = config()
  if (!settings) throw new Error('iCloud connection storage unavailable')
  const db = database ??= new Firestore({ projectId: settings.projectId, databaseId: settings.databaseId })
  const collection = db.collection('privateICloudConnections')
  const context = (user: string, revision: string) => Buffer.from(`time2gather:icloud:v1:${user}:${revision}`)

  return {
    async read (user: string) {
      return (await collection.doc(user).get()).data() as Record | undefined
    },
    open (user: string, record: Record) {
      const [nonce,
        tag,
        ciphertext] = record.sealed.split('.').map(value => Buffer.from(value, 'base64'))
      const cipher = createDecipheriv('aes-256-gcm', settings.key, nonce)
      cipher.setAAD(context(user, record.revision))
      cipher.setAuthTag(tag)
      return JSON.parse(Buffer.concat([cipher.update(ciphertext), cipher.final()]).toString()) as Connection
    },
    async replace (user: string, previous: string | undefined, connection?: Connection) {
      const reference = collection.doc(user)
      const revision = randomUUID()
      return db.runTransaction(async (transaction) => {
        const current = (await transaction.get(reference)).data() as Record | undefined
        if (current?.revision !== previous) return false
        if (connection) {
          const nonce = randomBytes(12)
          const cipher = createCipheriv('aes-256-gcm', settings.key, nonce)
          cipher.setAAD(context(user, revision))
          const ciphertext = Buffer.concat([cipher.update(JSON.stringify(connection)), cipher.final()])
          const sealed = [nonce, cipher.getAuthTag(), ciphertext].map(value => value.toString('base64')).join('.')
          transaction.set(reference, { revision, sealed })
        } else if (current) transaction.delete(reference)
        return true
      })
    },
    async disconnect (user: string) {
      await collection.doc(user).delete()
    },
  }
}
