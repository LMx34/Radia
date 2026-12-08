// Which characters a TrueType font can draw, from its character map (the
// "cmap" table; formats 4 and 12, which cover the fonts here).
//
// next/og fetches any character its fonts lack while it draws: other
// alphabets from Google Fonts, emoji from a public image library. That would
// send part of someone's name to another service, and it can't draw
// right-to-left writing such as Arabic properly anyway. So the card checks a
// name against its own fonts first (see draw.tsx). No imports, so the unit
// tests can load it directly.

export function charactersIn(font: Uint8Array): Set<number> {
  const view = new DataView(font.buffer, font.byteOffset, font.byteLength);
  let cmap = -1;
  for (let table = 0; table < view.getUint16(4); table += 1) {
    const record = 12 + table * 16;
    const tag = String.fromCharCode(...font.subarray(record, record + 4));
    if (tag === "cmap") cmap = view.getUint32(record + 8);
  }
  if (cmap < 0) throw new Error("This font has no character map.");

  // The best subtable: format 12 (all of Unicode), else format 4 (the
  // commonest characters), from the Unicode or Windows platform.
  let best = -1;
  let bestFormat = 0;
  for (let subtable = 0; subtable < view.getUint16(cmap + 2); subtable += 1) {
    const record = cmap + 4 + subtable * 8;
    const platform = view.getUint16(record);
    const encoding = view.getUint16(record + 2);
    const offset = cmap + view.getUint32(record + 4);
    const format = view.getUint16(offset);
    const unicode = platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10));
    if (unicode && (format === 12 || format === 4) && format > bestFormat) {
      best = offset;
      bestFormat = format;
    }
  }
  if (best < 0) throw new Error("This font's character map isn't one Radia can read.");

  const characters = new Set<number>();
  if (bestFormat === 12) {
    for (let group = 0; group < view.getUint32(best + 12); group += 1) {
      const at = best + 16 + group * 12;
      const start = view.getUint32(at);
      const end = view.getUint32(at + 4);
      const firstGlyph = view.getUint32(at + 8);
      for (let code = start; code <= end; code += 1) if (firstGlyph + (code - start) !== 0) characters.add(code);
    }
    return characters;
  }
  const segments = view.getUint16(best + 6) / 2;
  const ends = best + 14;
  const starts = ends + segments * 2 + 2;
  const deltas = starts + segments * 2;
  const rangeOffsets = deltas + segments * 2;
  for (let segment = 0; segment < segments; segment += 1) {
    const start = view.getUint16(starts + segment * 2);
    const end = view.getUint16(ends + segment * 2);
    const delta = view.getInt16(deltas + segment * 2);
    const rangeOffset = view.getUint16(rangeOffsets + segment * 2);
    for (let code = start; code <= end && code !== 0xffff; code += 1) {
      let glyph: number;
      if (rangeOffset === 0) {
        glyph = (code + delta) & 0xffff;
      } else {
        glyph = view.getUint16(rangeOffsets + segment * 2 + rangeOffset + (code - start) * 2);
        if (glyph !== 0) glyph = (glyph + delta) & 0xffff;
      }
      if (glyph !== 0) characters.add(code);
    }
  }
  return characters;
}

// Whether the font has every character of the text (spaces aside, since the
// card lays words out with gaps rather than drawing spaces).
export function canDraw(text: string, characters: Set<number>): boolean {
  for (const character of text) {
    if (!/\s/u.test(character) && !characters.has(character.codePointAt(0)!)) return false;
  }
  return true;
}
