/**
 * Pure TypeScript Multi-Page PDF 1.4 Binary Writer.
 * Embeds crisp rendered page JPEG bitstreams at exact millimeter-to-point dimensions
 * (1 mm = 72 / 25.4 pt) with zero external library dependencies and 100% offline/APK reliability.
 */

export interface PdfRasterPageInput {
  widthMm: number;
  heightMm: number;
  pixelWidth: number;
  pixelHeight: number;
  jpegBytes: Uint8Array;
}

const MM_TO_PT = 72 / 25.4;

function encodeAscii(str: string): Uint8Array {
  const bytes = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    bytes[i] = str.charCodeAt(i) & 0xff;
  }
  return bytes;
}

export function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const commaIdx = dataUrl.indexOf(',');
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  if (typeof atob === 'function') {
    const bin = atob(base64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      arr[i] = bin.charCodeAt(i);
    }
    return arr;
  }
  // Node / tsx test fallback
  return new Uint8Array(Buffer.from(base64, 'base64'));
}

export function buildMultiPagePdfBytes(pages: PdfRasterPageInput[]): Uint8Array {
  if (pages.length === 0) {
    throw new Error('Cannot build PDF with zero pages.');
  }

  // Object allocation:
  // 1 = Catalog, 2 = Pages
  // For each page i (0-based):
  //   pageObj = 3 + i * 3
  //   contentsObj = 4 + i * 3
  //   imageObj = 5 + i * 3
  const pageObjIds = pages.map((_, i) => 3 + i * 3);
  const totalObjects = 2 + pages.length * 3;
  const objectChunks: Uint8Array[] = new Array(totalObjects + 1);

  objectChunks[1] = encodeAscii('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  objectChunks[2] = encodeAscii(
    `2 0 obj\n<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>\nendobj\n`
  );

  pages.forEach((p, i) => {
    const pageId = 3 + i * 3;
    const contentId = 4 + i * 3;
    const imgId = 5 + i * 3;
    const wPt = +(Math.max(10, p.widthMm) * MM_TO_PT).toFixed(2);
    const hPt = +(Math.max(10, p.heightMm) * MM_TO_PT).toFixed(2);

    const contentStreamStr = `q\n${wPt} 0 0 ${hPt} 0 0 cm\n/Im0 Do\nQ\n`;

    objectChunks[pageId] = encodeAscii(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${wPt} ${hPt}] /Resources << /XObject << /Im0 ${imgId} 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`
    );

    objectChunks[contentId] = encodeAscii(
      `${contentId} 0 obj\n<< /Length ${contentStreamStr.length} >>\nstream\n${contentStreamStr}endstream\nendobj\n`
    );

    const imgHeader = encodeAscii(
      `${imgId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${Math.round(p.pixelWidth)} /Height ${Math.round(p.pixelHeight)} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpegBytes.length} >>\nstream\n`
    );
    const imgFooter = encodeAscii('\nendstream\nendobj\n');
    const combinedImg = new Uint8Array(imgHeader.length + p.jpegBytes.length + imgFooter.length);
    combinedImg.set(imgHeader, 0);
    combinedImg.set(p.jpegBytes, imgHeader.length);
    combinedImg.set(imgFooter, imgHeader.length + p.jpegBytes.length);
    objectChunks[imgId] = combinedImg;
  });

  const header = encodeAscii('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const offsets: number[] = [0];
  let cursor = header.length;

  for (let id = 1; id <= totalObjects; id++) {
    offsets[id] = cursor;
    cursor += objectChunks[id].length;
  }

  const xrefOffset = cursor;
  let xrefStr = `xref\n0 ${totalObjects + 1}\n0000000000 65535 f \n`;
  for (let id = 1; id <= totalObjects; id++) {
    xrefStr += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  }
  const trailerStr = `trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  const footerBytes = encodeAscii(xrefStr + trailerStr);

  const output = new Uint8Array(cursor + footerBytes.length);
  output.set(header, 0);
  let pos = header.length;
  for (let id = 1; id <= totalObjects; id++) {
    output.set(objectChunks[id], pos);
    pos += objectChunks[id].length;
  }
  output.set(footerBytes, pos);
  return output;
}
