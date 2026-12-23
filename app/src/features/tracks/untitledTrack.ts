// Mirrors DiscWeave.Domain.Catalog.UntitledTrackTitle. The written title text is
// the only text used for files, tags, and exports; this module is for display.
const placeholder = 'untitled'
const bracketedPlaceholder = '[untitled]'

export type TrackTitleValue = {
  title: string
  hasNoTitle?: boolean
}

/** Whether the text is only "Untitled", optionally followed by bracketed text. */
export function isUntitledPlaceholder(title: string) {
  const text = title.trim()
  const normalized = text.toLowerCase().startsWith(bracketedPlaceholder)
    ? placeholder + text.slice(bracketedPlaceholder.length)
    : text

  return (
    normalized.slice(0, versionStart(normalized)).trim().toLowerCase() ===
    placeholder
  )
}

/** The trailing bracketed text of a title, such as "(Siriusmo Remix)". */
export function untitledVersionText(title: string) {
  const text = title.trim()
  const start = text.toLowerCase().startsWith(bracketedPlaceholder)
    ? Math.max(versionStart(text), bracketedPlaceholder.length)
    : versionStart(text)

  return start === 0 ? '' : text.slice(start).trim()
}

/** The editable version value: "Siriusmo Remix" for "(Siriusmo Remix)". */
export function untitledVersionValue(title: string) {
  const text = untitledVersionText(title)
  return groupStart(text, text.length) === 0 && text.startsWith('(')
    ? text.slice(1, -1)
    : text
}

/** Replaces only the version part of the written title. */
export function withUntitledVersion(title: string, version: string) {
  const text = title.trim()
  const versionText = untitledVersionText(text)
  const base = text.slice(0, text.length - versionText.length).trim()
  const nextVersion = version.trimStart()
  if (nextVersion.trim() === '') {
    return base
  }

  if (versionStart(nextVersion.trim()) === 0) {
    return `${base} ${nextVersion}`
  }

  // An unfinished bracket would make the version unreadable, so leave it out.
  const bracketed = `(${nextVersion})`
  return `${base} ${
    versionStart(bracketed) === 0
      ? bracketed
      : `(${nextVersion.replaceAll(/[()[\]]/g, '')})`
  }`
}

/** Plain text form of a track title for labels that cannot be styled. */
export function trackTitleText({ title, hasNoTitle }: TrackTitleValue) {
  return hasNoTitle
    ? ['Untitled', untitledVersionText(title)].filter(Boolean).join(' ')
    : title
}

function versionStart(text: string) {
  let start = text.length
  let end = text.length
  while (end > 0) {
    const nextStart = groupStart(text, end)
    if (nextStart === null) {
      break
    }
    start = nextStart
    end = text.slice(0, nextStart).trimEnd().length
  }

  return start
}

function groupStart(text: string, end: number) {
  const close = text[end - 1]
  if (close !== ')' && close !== ']') {
    return null
  }

  const open = close === ')' ? '(' : '['
  let depth = 0
  for (let index = end - 1; index >= 0; index -= 1) {
    if (text[index] === close) {
      depth += 1
    } else if (text[index] === open) {
      depth -= 1
      if (depth === 0) {
        return index
      }
    }
  }

  return null
}
