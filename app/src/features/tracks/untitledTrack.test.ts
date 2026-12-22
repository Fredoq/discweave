import { describe, expect, it } from 'vitest'
import {
  isUntitledPlaceholder,
  trackTitleText,
  untitledVersionText,
  untitledVersionValue,
  withUntitledVersion,
} from './untitledTrack'

describe('untitled track titles', () => {
  it.each([
    ['Untitled', true, ''],
    ['  UNTITLED ', true, ''],
    ['[untitled]', true, ''],
    ['Untitled (Siriusmo Remix)', true, '(Siriusmo Remix)'],
    ['[untitled] (Siriusmo Remix)', true, '(Siriusmo Remix)'],
    ['Untitled (Remix (Part 2)) [Live]', true, '(Remix (Part 2)) [Live]'],
    ['Untitled 1', false, ''],
    ['Untitled Love', false, ''],
    ['Untitled (Part 1) Extended', false, ''],
    ['Blue Monday (Live)', false, '(Live)'],
    ['Untitled)', false, ''],
  ])('reads %s', (title, isPlaceholder, version) => {
    expect(isUntitledPlaceholder(title)).toBe(isPlaceholder)
    expect(untitledVersionText(title)).toBe(version)
  })

  it('shows Untitled with the version only for marked tracks', () => {
    expect(trackTitleText({ title: 'A1 (Dub)', hasNoTitle: true })).toBe(
      'Untitled (Dub)',
    )
    expect(trackTitleText({ title: 'A1 (Dub)', hasNoTitle: false })).toBe(
      'A1 (Dub)',
    )
  })

  it.each([
    ['Untitled', 'Dub', 'Untitled (Dub)'],
    ['Untitled (Dub)', 'Siriusmo Remix', 'Untitled (Siriusmo Remix)'],
    ['Untitled (Dub)', '', 'Untitled'],
    ['[untitled] (Dub)', 'Live', '[untitled] (Live)'],
    ['Untitled', 'Remix (Part 2)', 'Untitled (Remix (Part 2))'],
    ['Untitled', 'Remix (Part', 'Untitled (Remix Part)'],
    ['Untitled', '(Dub) [Live]', 'Untitled (Dub) [Live]'],
  ])('changes only the version of %s to "%s"', (title, version, expected) => {
    expect(withUntitledVersion(title, version)).toBe(expected)
  })

  it('edits a single version without its brackets', () => {
    expect(untitledVersionValue('Untitled (Siriusmo Remix)')).toBe(
      'Siriusmo Remix',
    )
    expect(untitledVersionValue('Untitled (Dub) [Live]')).toBe('(Dub) [Live]')
  })
})
