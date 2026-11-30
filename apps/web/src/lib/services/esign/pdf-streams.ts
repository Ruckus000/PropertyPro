/**
 * A PDF the signing flow can load without running out of memory.
 *
 * pdf-lib inflates every object stream and cross-reference stream while it
 * parses, with no limit, and a few kilobytes of deflate can expand to
 * gigabytes. Those are the streams a parser must decode before it knows
 * anything else about the file, so they are inflated here first, under one
 * budget for the whole file. Page content streams are left alone: pdf-lib does
 * not decode them when it loads.
 */
import zlib from 'node:zlib';

/** Largest PDF accepted for signing. */
export const ESIGN_PDF_MAX_BYTES = 50 * 1024 * 1024;
/** Everything the object and cross-reference streams of one file may inflate to. */
const STREAM_OUTPUT_BUDGET = 64 * 1024 * 1024;

/**
 * Throws when the file's object and cross-reference streams inflate past the
 * budget. A stream that does not inflate for any other reason is left for
 * pdf-lib to refuse in its own words.
 *
 * ponytail: found by scanning for `stream` keywords, not by parsing the file,
 * so a file that hides a stream from the scan is read by pdf-lib unguarded.
 * Trigger: a stored PDF whose load takes over 1 GB of memory.
 */
export function assertStreamsWithinBudget(bytes: Uint8Array): void {
  const text = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('latin1');
  let budget = STREAM_OUTPUT_BUDGET;
  let from = 0;
  for (;;) {
    const keyword = text.indexOf('stream', from);
    if (keyword === -1) return;
    from = keyword + 6;
    // `endstream` also contains the keyword; only the one that opens a stream counts.
    if (keyword >= 3 && text.startsWith('end', keyword - 3)) continue;

    const dictStart = text.lastIndexOf('obj', keyword);
    const dict = dictStart === -1 ? '' : text.slice(dictStart, keyword);
    if (!/\/(ObjStm|XRef)\b/.test(dict)) continue;

    let dataStart = keyword + 6;
    if (text[dataStart] === '\r') dataStart += 1;
    if (text[dataStart] === '\n') dataStart += 1;

    const declared = /\/Length\s+(\d+)(?!\s+\d+\s+R)/.exec(dict);
    let dataEnd = declared ? dataStart + Number(declared[1]) : -1;
    if (dataEnd < dataStart || dataEnd > bytes.length) dataEnd = text.indexOf('endstream', dataStart);
    if (dataEnd === -1) continue;
    from = dataEnd;

    if (budget <= 0) throw new Error('The PDF has streams that expand past the limit');
    try {
      const inflated = zlib.inflateSync(bytes.subarray(dataStart, dataEnd), {
        maxOutputLength: budget,
      });
      budget -= inflated.length;
    } catch (error) {
      if ((error as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE') {
        throw new Error('The PDF has streams that expand past the limit');
      }
    }
  }
}
