/**
 * Source-reading tests look admin components up by file name, so they keep working when a
 * component moves between feature folders under components/admin/.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'

const ADMIN_DIR = path.resolve(__dirname, '../../../components/admin')

let index: Map<string, string> | null = null

function buildIndex(): Map<string, string> {
  const map = new Map<string, string>()
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name)
      if (statSync(full).isDirectory()) walk(full)
      else if (map.has(name)) throw new Error(`Two admin components share the file name ${name}`)
      else map.set(name, full)
    }
  }
  walk(ADMIN_DIR)
  return map
}

/** Absolute path of components/admin/**\/<fileName>; throws if it is missing. */
export function adminComponentPath(fileName: string): string {
  index ??= buildIndex()
  const found = index.get(fileName)
  if (!found) throw new Error(`No admin component named ${fileName}`)
  return found
}

export function readAdminComponent(fileName: string): string {
  return readFileSync(adminComponentPath(fileName), 'utf8')
}
