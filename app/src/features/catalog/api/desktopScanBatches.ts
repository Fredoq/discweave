import type {
  DesktopFolderScanFileRequest,
  DesktopFolderScanRequest,
} from './catalogTypes'

/**
 * Upper bound for one desktop scan request body. The backend rejects scan
 * bodies above 128 MiB with HTTP 413; batches stay well below that.
 */
export const desktopScanBatchBudgetBytes = 32 * 1024 * 1024

// Mirrors the backend import preview budget for cover candidates per folder.
const maxCoverCandidatesPerFolder = 32
const maxCoverCandidateBytesPerFolder = 64 * 1024 * 1024

// A release root is the audio folder itself, or up to two levels above it
// for disc folders and vinyl side folders.
const releaseRootLevelsAboveAudio = 2

const sideFolderPattern = /^side\s+[a-z0-9]+$/i
// Conservative match for disc folders such as "CD1", "Disc 2 - Bonus" or
// "Part 3", used alongside the collection's disc-folder templates. A false
// match only keeps more files in one batch.
const discFolderPattern = /^(\p{L}+[\s._-]*\d+(\b|$)|\d{1,2}$)/u
const discToken = '{disc}'
const templateTokenExpressions: Record<string, string> = {
  artist: '.+?',
  disc: String.raw`\d{1,3}`,
  discTitle: '.+?',
  catalogNumber: String.raw`[^\],]+?`,
  position: String.raw`\d{1,3}`,
  releaseDate: String.raw`\d{4}-\d{2}-\d{2}`,
  title: '.+?',
}

export type DesktopScanSplitOptions = {
  budgetBytes?: number
  /** Active disc-folder templates of the collection, such as "CD {disc}". */
  discTemplates?: string[]
}

const utf8 = new TextEncoder()

type FolderKinds = {
  isDisc: (name: string) => boolean
  isSide: (name: string) => boolean
}

type ReleaseUnit = {
  /** Lowercase relative folder that is the release root of the unit. */
  root: string
  indexes: number[]
}

type FolderNode = {
  name: string
  fileIndexes: number[]
  children: Map<string, FolderNode>
  hasAudio: boolean
}

/** Whether a scan can be sent as one request without splitting or shrinking. */
export function fitsDesktopScanBudget(
  scan: DesktopFolderScanRequest,
  budgetBytes = desktopScanBatchBudgetBytes,
) {
  return (
    jsonByteLength({ ...scan, files: [] }) +
      sum(scan.files.map(fileEntrySize)) <=
    budgetBytes
  )
}

/**
 * Splits a desktop scan into requests that each fit the batch budget. Files of
 * one release always stay in the same request, so the backend groups them the
 * same way as a single request. The first request carries the diagnostics and
 * ignored-file count.
 */
export function splitDesktopScan(
  scan: DesktopFolderScanRequest,
  options: DesktopScanSplitOptions = {},
): DesktopFolderScanRequest[] {
  const budgetBytes = options.budgetBytes ?? desktopScanBatchBudgetBytes
  const trimmed = trimCoverArtifacts(scan)
  const files = [...trimmed.files]
  const fileSizes = files.map(fileEntrySize)
  const fixedSize = jsonByteLength({ ...trimmed, files: [] })
  if (fixedSize + sum(fileSizes) <= budgetBytes) {
    return [trimmed]
  }

  const batches: number[][] = []
  let current: number[] = []
  let currentSize = fixedSize
  const kinds = folderKinds(options.discTemplates ?? [])
  const isDiscLike = (name: string) =>
    discFolderPattern.test(name) || kinds.isDisc(name) || kinds.isSide(name)
  for (const unit of releaseUnits(files, isDiscLike)) {
    if (fixedSize + unitSize(unit, fileSizes) > budgetBytes) {
      keepOnlyReleaseCovers(files, unit, kinds)
      for (const index of unit.indexes) {
        fileSizes[index] = fileEntrySize(files[index])
      }
      dropCoversUntilFits(files, unit, fileSizes, budgetBytes - fixedSize)
    }

    const size = unitSize(unit, fileSizes)
    if (current.length > 0 && currentSize + size > budgetBytes) {
      batches.push(current)
      current = []
      currentSize = fixedSize
    }

    current.push(...unit.indexes)
    currentSize += size
  }

  if (current.length > 0 || batches.length === 0) {
    batches.push(current)
  }

  return batches.map((indexes, batchIndex) => ({
    ...trimmed,
    files: [...indexes]
      .sort((left, right) => left - right)
      .map((index) => files[index]),
    ignoredFileCount: batchIndex === 0 ? trimmed.ignoredFileCount : 0,
    diagnostics: batchIndex === 0 ? trimmed.diagnostics : [],
  }))
}

function unitSize(unit: ReleaseUnit, fileSizes: number[]) {
  return sum(unit.indexes.map((index) => fileSizes[index]))
}

// A release too large for one request, such as a box set with large scans in
// every disc folder, keeps only the cover the backend would select from each
// release folder in the unit. The other images stay as paths and can be
// uploaded later.
function keepOnlyReleaseCovers(
  files: DesktopFolderScanFileRequest[],
  unit: ReleaseUnit,
  kinds: FolderKinds,
) {
  const roots = unitReleaseRoots(files, unit, kinds)
  const imagesByRoot = new Map<string, number[]>()
  for (const index of unit.indexes) {
    const folder = folderKey(files[index].relativePath)
    if (!isAudio(files[index]) && roots.has(folder)) {
      imagesByRoot.set(folder, [...(imagesByRoot.get(folder) ?? []), index])
    }
  }

  const selected = new Set(
    [...imagesByRoot.values()].map((indexes) =>
      preferredCoverIndex(files, indexes),
    ),
  )
  for (const index of unit.indexes) {
    const file = files[index]
    if (!isAudio(file) && file.coverArtifact !== null && !selected.has(index)) {
      files[index] = { ...file, coverArtifact: null }
    }
  }
}

// Last resort for a release that is still too large: drop the largest
// remaining cover bytes until it fits. Those covers stay as paths.
function dropCoversUntilFits(
  files: DesktopFolderScanFileRequest[],
  unit: ReleaseUnit,
  fileSizes: number[],
  budgetBytes: number,
) {
  const withCovers = unit.indexes
    .filter((index) => files[index].coverArtifact !== null)
    .sort((left, right) => fileSizes[right] - fileSizes[left])
  for (const index of withCovers) {
    if (unitSize(unit, fileSizes) <= budgetBytes) {
      return
    }

    files[index] = { ...files[index], coverArtifact: null }
    fileSizes[index] = fileEntrySize(files[index])
  }
}

// Mirrors the backend release roots: an audio folder; a disc folder's parent
// when all its audio subfolders are disc folders; a side folder's parent when
// all are side folders; and for a side folder inside a disc folder, the disc
// folder or, when all its siblings are disc folders, their parent.
function unitReleaseRoots(
  files: DesktopFolderScanFileRequest[],
  unit: ReleaseUnit,
  kinds: FolderKinds,
) {
  const audioFolders = unit.indexes
    .filter((index) => isAudio(files[index]))
    .map((index) => folderKey(files[index].relativePath))
  const audioChildren = new Map<string, Set<string>>()
  for (const folder of audioFolders) {
    const segments = folder.split('/').filter(Boolean)
    segments.forEach((segment, depth) => {
      const parent = segments.slice(0, depth).join('/')
      audioChildren.set(
        parent,
        (audioChildren.get(parent) ?? new Set()).add(segment),
      )
    })
  }

  const onlyChildren = (folder: string, matches: (name: string) => boolean) =>
    [...(audioChildren.get(folder) ?? [])].every(matches)
  const parentOf = (folder: string) => folder.split('/').slice(0, -1).join('/')
  const nameOf = (folder: string) => folder.split('/').at(-1) ?? ''
  const canClimb = (folder: string) => folder !== unit.root && folder.length > 0
  return new Set(
    audioFolders.map((folder) => {
      if (!canClimb(folder)) {
        return folder
      }

      const parent = parentOf(folder)
      if (!kinds.isSide(nameOf(folder))) {
        return kinds.isDisc(nameOf(folder)) &&
          onlyChildren(parent, kinds.isDisc)
          ? parent
          : folder
      }

      if (canClimb(parent) && kinds.isDisc(nameOf(parent))) {
        return onlyChildren(parentOf(parent), kinds.isDisc)
          ? parentOf(parent)
          : parent
      }

      return onlyChildren(parent, kinds.isSide) ? parent : folder
    }),
  )
}

/**
 * Drops cover image bytes that the backend would discard: images outside any
 * possible release root folder, and candidates beyond the per-folder preview
 * budget. The image a draft would select as its cover keeps its bytes.
 */
export function trimCoverArtifacts(
  scan: DesktopFolderScanRequest,
): DesktopFolderScanRequest {
  if (scan.scanMode !== 'full') {
    return scan
  }

  const releaseRootFolders = possibleReleaseRootFolders(scan.files)
  const imagesByFolder = new Map<string, number[]>()
  scan.files.forEach((file, index) => {
    if (isAudio(file)) {
      return
    }

    const folder = folderKey(file.relativePath)
    imagesByFolder.set(folder, [...(imagesByFolder.get(folder) ?? []), index])
  })

  const kept = new Set<number>()
  for (const [folder, indexes] of imagesByFolder) {
    if (releaseRootFolders.has(folder)) {
      for (const index of keptCoverIndexes(scan.files, indexes)) {
        kept.add(index)
      }
    }
  }

  return {
    ...scan,
    files: scan.files.map((file, index) =>
      isAudio(file) || file.coverArtifact === null || kept.has(index)
        ? file
        : { ...file, coverArtifact: null },
    ),
  }
}

function keptCoverIndexes(
  files: DesktopFolderScanFileRequest[],
  indexes: number[],
) {
  const kept = new Set<number>()
  const selected = preferredCoverIndex(files, indexes)
  if (selected !== null) {
    kept.add(selected)
  }

  let keptBytes = 0
  let keptCount = 0
  for (const index of indexes) {
    const artifact = files[index].coverArtifact
    if (!artifact) {
      continue
    }

    if (
      keptCount >= maxCoverCandidatesPerFolder ||
      keptBytes + artifact.sizeBytes > maxCoverCandidateBytesPerFolder
    ) {
      break
    }

    kept.add(index)
    keptCount++
    keptBytes += artifact.sizeBytes
  }

  return kept
}

// Mirrors the backend cover choice: cover, folder, front, AlbumArt*Large,
// then the largest image in the release folder.
function preferredCoverIndex(
  files: DesktopFolderScanFileRequest[],
  indexes: number[],
) {
  const stem = (index: number) =>
    fileName(files[index].relativePath)
      .replace(/\.[^.]*$/, '')
      .toLowerCase()
  const name = (index: number) => fileName(files[index].relativePath)
  const rules = [
    (index: number) => stem(index) === 'cover',
    (index: number) => stem(index) === 'folder',
    (index: number) => stem(index) === 'front',
    (index: number) =>
      name(index).toLowerCase().startsWith('albumart') &&
      name(index).toLowerCase().includes('large'),
  ]
  for (const rule of rules) {
    const match = indexes.find(rule)
    if (match !== undefined) {
      return match
    }
  }

  return indexes.reduce<number | null>(
    (largest, index) =>
      largest === null || files[index].sizeBytes > files[largest].sizeBytes
        ? index
        : largest,
    null,
  )
}

function possibleReleaseRootFolders(files: DesktopFolderScanFileRequest[]) {
  const folders = new Set<string>()
  for (const file of files) {
    if (!isAudio(file)) {
      continue
    }

    let segments = pathSegments(file.relativePath).slice(0, -1)
    for (let level = 0; level <= releaseRootLevelsAboveAudio; level++) {
      folders.add(segments.join('/').toLowerCase())
      if (segments.length === 0) {
        break
      }

      segments = segments.slice(0, -1)
    }
  }

  return folders
}

// Splits the folder tree into units that never separate files of one release.
// A folder is split into its subfolders only when none of its subfolders with
// audio looks like a disc or side folder of a multi-disc release.
function releaseUnits(
  files: DesktopFolderScanFileRequest[],
  isDiscLike: (name: string) => boolean,
) {
  const units: ReleaseUnit[] = []
  const visit = (node: FolderNode, path: string) => {
    const children = [...node.children.values()].sort((left, right) =>
      left.name.localeCompare(right.name),
    )
    if (children.some((child) => child.hasAudio && isDiscLike(child.name))) {
      units.push({ root: path, indexes: subtreeFileIndexes(node) })
      return
    }

    if (node.fileIndexes.length > 0) {
      units.push({ root: path, indexes: node.fileIndexes })
    }

    for (const child of children) {
      const childPath = path ? `${path}/${child.name}` : child.name
      visit(child, childPath.toLowerCase())
    }
  }
  visit(buildFolderTree(files), '')
  return units
}

function buildFolderTree(files: DesktopFolderScanFileRequest[]) {
  const root = folderNode('')
  files.forEach((file, index) => {
    let node = root
    if (isAudio(file)) {
      node.hasAudio = true
    }

    for (const segment of pathSegments(file.relativePath).slice(0, -1)) {
      const key = segment.toLowerCase()
      let child = node.children.get(key)
      if (!child) {
        child = folderNode(segment)
        node.children.set(key, child)
      }

      node = child
      if (isAudio(file)) {
        node.hasAudio = true
      }
    }

    node.fileIndexes.push(index)
  })

  return root
}

function subtreeFileIndexes(node: FolderNode): number[] {
  return [
    ...node.fileIndexes,
    ...[...node.children.values()].flatMap(subtreeFileIndexes),
  ]
}

function folderNode(name: string): FolderNode {
  return { name, fileIndexes: [], children: new Map(), hasAudio: false }
}

// Release roots follow the collection's disc templates when they are known;
// the broader name heuristic only keeps more files together in one batch.
function folderKinds(templates: string[]): FolderKinds {
  const patterns = templates.flatMap(compileDiscTemplate)
  return {
    isDisc: (name) =>
      patterns.length > 0
        ? patterns.some((pattern) => pattern.test(name.trim()))
        : discFolderPattern.test(name),
    isSide: (name) => sideFolderPattern.test(name),
  }
}

// Mirrors the backend import template matching closely enough to recognize
// disc folders; templates without a {disc} token never name disc folders.
function compileDiscTemplate(template: string): RegExp[] {
  const parts = template.includes(discToken) ? templateParts(template) : null
  if (!parts) {
    return []
  }

  let expression = String.raw`^\s*`
  for (const [index, part] of parts.entries()) {
    if (part.startsWith('{')) {
      const tokenExpression = templateTokenExpressions[part.slice(1, -1)]
      if (!tokenExpression) {
        return []
      }

      expression += tokenExpression
    } else {
      expression += literalExpression(part, parts[index + 1] === discToken)
    }
  }

  return [new RegExp(expression + String.raw`\s*$`, 'i')]
}

// Splits a template into literal text and {token} parts; null when a token
// is not closed.
function templateParts(template: string) {
  const parts: string[] = []
  let rest = template
  while (rest.length > 0) {
    const open = rest.indexOf('{')
    if (open < 0) {
      parts.push(rest)
      break
    }

    const close = rest.indexOf('}', open)
    if (close < 0) {
      return null
    }

    if (open > 0) {
      parts.push(rest.slice(0, open))
    }
    parts.push(rest.slice(open, close + 1))
    rest = rest.slice(close + 1)
  }

  return parts
}

function literalExpression(text: string, beforeDiscToken: boolean) {
  return [...text]
    .map((character, index) =>
      literalCharacterExpression(
        character,
        beforeDiscToken && text.slice(index).trim() === '',
      ),
    )
    .join('')
}

function literalCharacterExpression(
  character: string,
  beforeDiscToken: boolean,
) {
  if (/\s/.test(character)) {
    return beforeDiscToken ? String.raw`\s*` : String.raw`\s+`
  }

  return character === '-'
    ? String.raw`\s*[-–—]\s*`
    : character.replace(/[.*+?^${}()|[\]\\/]/g, String.raw`\$&`)
}

function isAudio(file: DesktopFolderScanFileRequest) {
  return file.format !== null
}

function folderKey(relativePath: string) {
  return pathSegments(relativePath).slice(0, -1).join('/').toLowerCase()
}

function fileName(relativePath: string) {
  return pathSegments(relativePath).at(-1) ?? ''
}

function pathSegments(relativePath: string) {
  return relativePath
    .replaceAll('\\', '/')
    .split('/')
    .filter((segment) => segment.length > 0)
}

// A file entry in the files array, including its separating comma.
function fileEntrySize(file: DesktopFolderScanFileRequest) {
  return jsonByteLength(file) + 1
}

function jsonByteLength(value: unknown) {
  return utf8.encode(JSON.stringify(value)).length
}

function sum(values: number[]) {
  return values.reduce((total, value) => total + value, 0)
}
