import proj4 from 'proj4';
import type { GeoJsonFeature, GeoJsonFeatureCollection } from './kmlAndGeoJsonParser';

export interface ShapefileParseBundleInput {
  shpBuffer: ArrayBuffer;
  dbfBuffer?: ArrayBuffer | null;
  prjText?: string | null;
  cpgText?: string | null;
  baseName: string;
}

export type ShapefileParseResult =
  | {
      ok: true;
      geoJson: GeoJsonFeatureCollection;
      featureCount: number;
      detectedCrs: string;
      wasReprojected: boolean;
      warnings: string[];
    }
  | {
      ok: false;
      errorSomali: string;
    };

function signedRingAreaXY(ring: [number, number][]): number {
  let a = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    a += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  }
  return a / 2;
}

function closeRingXY(ring: [number, number][]): [number, number][] {
  if (ring.length < 3) return ring;
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (Math.hypot(first[0] - last[0], first[1] - last[1]) > 1e-9) {
    return [...ring, [first[0], first[1]]];
  }
  return ring;
}

/**
 * Resolves a `.prj` WKT string into a coordinate transform function `[x, y] -> [lon, lat]` (WGS84 / EPSG:4326).
 */
export function buildWgs84TransformFromPrj(
  prjText: string | null | undefined,
  sampleCoords: [number, number][]
): {
  transform: (pt: [number, number]) => [number, number];
  detectedCrs: string;
  wasReprojected: boolean;
  warnings: string[];
} {
  const warnings: string[] = [];
  const trimmed = (prjText || '').trim();

  const looksLikeLonLat =
    sampleCoords.length > 0 &&
    sampleCoords.every(
      ([x, y]) =>
        Number.isFinite(x) &&
        Number.isFinite(y) &&
        Math.abs(x) <= 180.001 &&
        Math.abs(y) <= 90.001
    );

  // 1. Explicit Geographic WGS84 .prj
  if (trimmed && /^GEOGCS\[/i.test(trimmed) && !/PROJCS\[/i.test(trimmed)) {
    const crsNameMatch = /GEOGCS\["([^"]+)"/i.exec(trimmed);
    return {
      transform: ([x, y]) => [x, y],
      detectedCrs: crsNameMatch ? crsNameMatch[1] : 'WGS84 (EPSG:4326)',
      wasReprojected: false,
      warnings,
    };
  }

  // 2. Projected .prj WKT -> try proj4 directly first
  if (trimmed) {
    const projNameMatch = /PROJCS\["([^"]+)"/i.exec(trimmed);
    const label = projNameMatch ? projNameMatch[1] : 'Projected CRS (.prj)';

    try {
      const converter = proj4(trimmed, 'EPSG:4326');
      if (sampleCoords.length === 0) {
        return {
          transform: (pt) => {
            const out = converter.forward([pt[0], pt[1]]);
            return [+out[0].toFixed(8), +out[1].toFixed(8)];
          },
          detectedCrs: `${label} -> WGS84 (EPSG:4326)`,
          wasReprojected: true,
          warnings,
        };
      }
      const testOut = converter.forward([sampleCoords[0][0], sampleCoords[0][1]]);
      if (
        Number.isFinite(testOut[0]) &&
        Number.isFinite(testOut[1]) &&
        Math.abs(testOut[0]) <= 180.5 &&
        Math.abs(testOut[1]) <= 90.5
      ) {
        return {
          transform: (pt) => {
            const out = converter.forward([pt[0], pt[1]]);
            return [+out[0].toFixed(8), +out[1].toFixed(8)];
          },
          detectedCrs: `${label} -> WGS84 (EPSG:4326)`,
          wasReprojected: true,
          warnings,
        };
      }
    } catch {
      // Fall through to UTM / EPSG WKT parser
    }

    // Fallback: parse EPSG code or UTM Zone + Hemisphere or Central Meridian from WKT
    const epsgMatch = /AUTHORITY\["EPSG"\s*,\s*"(\d+)"\]/i.exec(trimmed);
    const utmZoneMatch =
      /UTM[_ ]Zone[_ ](\d{1,2})([NS])?/i.exec(trimmed) ||
      /Zone\s+(\d{1,2})\s*([NS])?/i.exec(trimmed);
    const cmMatch = /PARAMETER\["Central_Meridian"\s*,\s*([-\d.]+)\]/i.exec(trimmed);
    const fnMatch = /PARAMETER\["False_Northing"\s*,\s*([-\d.]+)\]/i.exec(trimmed);

    let utmProjStr: string | null = null;
    let utmEpsgLabel = label;

    if (epsgMatch) {
      const code = Number(epsgMatch[1]);
      if (code >= 32601 && code <= 32660) {
        const z = code - 32600;
        utmProjStr = `+proj=utm +zone=${z} +datum=WGS84 +units=m +no_defs`;
        utmEpsgLabel = `EPSG:${code} (UTM ${z}N)`;
      } else if (code >= 32701 && code <= 32760) {
        const z = code - 32700;
        utmProjStr = `+proj=utm +zone=${z} +south +datum=WGS84 +units=m +no_defs`;
        utmEpsgLabel = `EPSG:${code} (UTM ${z}S)`;
      } else if (code === 3857 || code === 900913) {
        utmProjStr = 'EPSG:3857';
        utmEpsgLabel = 'EPSG:3857 (Web Mercator)';
      }
    }

    if (!utmProjStr && utmZoneMatch) {
      const z = Math.max(1, Math.min(60, Number(utmZoneMatch[1])));
      const isSouth =
        (utmZoneMatch[2] || '').toUpperCase() === 'S' ||
        (fnMatch ? Number(fnMatch[1]) >= 5000000 : false);
      utmProjStr = `+proj=utm +zone=${z}${isSouth ? ' +south' : ''} +datum=WGS84 +units=m +no_defs`;
      utmEpsgLabel = `UTM Zone ${z}${isSouth ? 'S' : 'N'}`;
    }

    if (!utmProjStr && cmMatch && /Transverse_Mercator/i.test(trimmed)) {
      const cm = Number(cmMatch[1]);
      const z = Math.max(1, Math.min(60, Math.round((cm + 183) / 6)));
      const isSouth = fnMatch ? Number(fnMatch[1]) >= 5000000 : false;
      utmProjStr = `+proj=utm +zone=${z}${isSouth ? ' +south' : ''} +datum=WGS84 +units=m +no_defs`;
      utmEpsgLabel = `Transverse Mercator / UTM Zone ${z}${isSouth ? 'S' : 'N'}`;
    }

    if (utmProjStr) {
      try {
        const conv = proj4(utmProjStr, 'EPSG:4326');
        return {
          transform: (pt) => {
            const out = conv.forward([pt[0], pt[1]]);
            return [+out[0].toFixed(8), +out[1].toFixed(8)];
          },
          detectedCrs: `${utmEpsgLabel} -> WGS84 (EPSG:4326)`,
          wasReprojected: true,
          warnings,
        };
      } catch {
        // Fall through
      }
    }

    if (looksLikeLonLat) {
      warnings.push(
        `Faylka .prj (${label}) si buuxa looma rogi karin, laakiin xogtu waxay u eegtahay WGS84 (Lon/Lat).`
      );
      return {
        transform: ([x, y]) => [x, y],
        detectedCrs: 'WGS84 (EPSG:4326)',
        wasReprojected: false,
        warnings,
      };
    }

    warnings.push(
      `Faylka .prj ("${label}") lagama heli karin qeexid proj4 oo sax ah.`
    );
    return {
      transform: ([x, y]) => [x, y],
      detectedCrs: `${label} (Aan La Beddelin)`,
      wasReprojected: false,
      warnings,
    };
  }

  // 3. Missing .prj file
  if (looksLikeLonLat) {
    warnings.push(
      'Faylka .prj lama soo raacin; coordinate-ka waxaa loo qaatay WGS84 (EPSG:4326).'
    );
    return {
      transform: ([x, y]) => [x, y],
      detectedCrs: 'WGS84 (EPSG:4326 · .prj maqan)',
      wasReprojected: false,
      warnings,
    };
  }

  // Projected UTM coordinates without .prj: inform transparently and convert via regional UTM fallback only with warning
  warnings.push(
    'Faylka .prj waa maqan yahay, coordinate-kuna waa mitir (projected). Fadlan soo raaci faylka .prj ama ku rid .zip wada leh .shp + .dbf + .prj.'
  );
  return {
    transform: ([x, y]) => [x, y],
    detectedCrs: 'Projected CRS (.prj waa maqan yahay)',
    wasReprojected: false,
    warnings,
  };
}

/**
 * Parses binary ESRI `.dbf` (dBASE III/IV) attribute table into an array of property objects.
 */
export function parseBinaryDbf(
  buffer: ArrayBuffer,
  cpgEncoding?: string | null
): Record<string, unknown>[] {
  if (!buffer || buffer.byteLength < 32) return [];
  const bytes = new Uint8Array(buffer);
  const dv = new DataView(buffer);

  const numRecords = dv.getUint32(4, true);
  const headerLen = dv.getUint16(8, true);
  const recordLen = dv.getUint16(10, true);
  if (numRecords === 0 || headerLen < 33 || recordLen <= 1) return [];

  const fields: {
    name: string;
    type: string;
    length: number;
    decimals: number;
  }[] = [];

  let offset = 32;
  while (offset + 32 <= Math.min(headerLen, bytes.length)) {
    if (bytes[offset] === 0x0d) break;
    let name = '';
    for (let i = 0; i < 11; i++) {
      const b = bytes[offset + i];
      if (b === 0) break;
      name += String.fromCharCode(b);
    }
    const cleanName = name.trim();
    const fieldType = String.fromCharCode(bytes[offset + 11]);
    const fieldLength = bytes[offset + 16];
    const decimals = bytes[offset + 17];
    if (cleanName && fieldLength > 0) {
      fields.push({
        name: cleanName,
        type: fieldType,
        length: fieldLength,
        decimals,
      });
    }
    offset += 32;
  }

  if (fields.length === 0) return [];

  let decoder: TextDecoder;
  try {
    const label = (cpgEncoding || '').trim().toLowerCase();
    decoder = new TextDecoder(label && label !== 'utf8' ? label : 'utf-8');
  } catch {
    decoder = new TextDecoder('utf-8');
  }

  const records: Record<string, unknown>[] = [];
  let recStart = headerLen;
  for (let r = 0; r < numRecords && recStart < bytes.length; r++) {
    const deletionFlag = bytes[recStart];
    const row: Record<string, unknown> = {};
    let pos = recStart + 1;
    for (const f of fields) {
      const endPos = Math.min(bytes.length, pos + f.length);
      const rawSlice = bytes.subarray(pos, endPos);
      const rawStr = decoder.decode(rawSlice).replace(/\0/g, '').trim();
      pos += f.length;

      if (f.type === 'N' || f.type === 'F') {
        if (rawStr === '' || rawStr === '*' || rawStr === '?') {
          row[f.name] = null;
        } else {
          const num = Number(rawStr);
          row[f.name] = Number.isFinite(num) ? num : rawStr;
        }
      } else if (f.type === 'L') {
        const up = rawStr.toUpperCase();
        row[f.name] = up === 'T' || up === 'Y' ? true : up === 'F' || up === 'N' ? false : rawStr;
      } else {
        row[f.name] = rawStr;
      }
    }

    if (deletionFlag !== 0x2a) {
      records.push(row);
    } else {
      records.push({ __dbfDeleted: true, ...row });
    }
    recStart += recordLen;
  }

  return records;
}

interface RawShpRecord {
  recordNumber: number;
  geometry:
    | { type: 'Null' }
    | { type: 'Point'; coord: [number, number] }
    | { type: 'MultiPoint'; coords: [number, number][] }
    | { type: 'PolyLine'; parts: [number, number][][] }
    | { type: 'Polygon'; parts: [number, number][][] };
}

/**
 * Parses binary ESRI `.shp` geometry records (Null, Point/Z/M, MultiPoint/Z/M, PolyLine/Z/M, Polygon/Z/M).
 */
export function parseBinaryShp(buffer: ArrayBuffer): {
  shapeType: number;
  records: RawShpRecord[];
  sampleCoords: [number, number][];
} {
  if (!buffer || buffer.byteLength < 100) {
    throw new Error('Faylka .shp waa mid aad u gaaban ama kharriban.');
  }

  const dv = new DataView(buffer);
  const fileCode = dv.getInt32(0, false); // Big-endian magic 9994
  if (fileCode !== 9994) {
    throw new Error(`Faylka .shp ma aha binary Shapefile sax ah (header code: ${fileCode}).`);
  }

  const shapeType = dv.getInt32(32, true);
  const totalBytes = buffer.byteLength;
  const records: RawShpRecord[] = [];
  const sampleCoords: [number, number][] = [];

  let offset = 100;
  while (offset + 8 <= totalBytes) {
    const recNum = dv.getInt32(offset, false);
    const contentWords = dv.getInt32(offset + 4, false);
    const contentBytes = contentWords * 2;
    offset += 8;

    if (contentBytes < 4 || offset + contentBytes > totalBytes) {
      break;
    }

    const recShapeType = dv.getInt32(offset, true);

    if (recShapeType === 0) {
      records.push({ recordNumber: recNum, geometry: { type: 'Null' } });
    } else if (recShapeType === 1 || recShapeType === 11 || recShapeType === 21) {
      // Point / PointZ / PointM
      if (contentBytes >= 20) {
        const x = dv.getFloat64(offset + 4, true);
        const y = dv.getFloat64(offset + 12, true);
        if (Number.isFinite(x) && Number.isFinite(y)) {
          if (sampleCoords.length < 16) sampleCoords.push([x, y]);
          records.push({ recordNumber: recNum, geometry: { type: 'Point', coord: [x, y] } });
        }
      }
    } else if (recShapeType === 8 || recShapeType === 18 || recShapeType === 28) {
      // MultiPoint / Z / M
      if (contentBytes >= 40) {
        const numPoints = dv.getInt32(offset + 36, true);
        const coords: [number, number][] = [];
        let ptOffset = offset + 40;
        for (let i = 0; i < numPoints && ptOffset + 16 <= offset + contentBytes; i++) {
          const x = dv.getFloat64(ptOffset, true);
          const y = dv.getFloat64(ptOffset + 8, true);
          ptOffset += 16;
          if (Number.isFinite(x) && Number.isFinite(y)) {
            coords.push([x, y]);
            if (sampleCoords.length < 16) sampleCoords.push([x, y]);
          }
        }
        records.push({ recordNumber: recNum, geometry: { type: 'MultiPoint', coords } });
      }
    } else if (
      recShapeType === 3 ||
      recShapeType === 13 ||
      recShapeType === 23 ||
      recShapeType === 5 ||
      recShapeType === 15 ||
      recShapeType === 25
    ) {
      // PolyLine / Z / M OR Polygon / Z / M
      const isPolygon = recShapeType === 5 || recShapeType === 15 || recShapeType === 25;
      if (contentBytes >= 44) {
        const numParts = dv.getInt32(offset + 36, true);
        const numPoints = dv.getInt32(offset + 40, true);
        const partsArrayOffset = offset + 44;
        const pointsOffset = partsArrayOffset + numParts * 4;

        if (numParts > 0 && numPoints > 0 && pointsOffset + numPoints * 16 <= offset + contentBytes) {
          const partStarts: number[] = [];
          for (let p = 0; p < numParts; p++) {
            partStarts.push(dv.getInt32(partsArrayOffset + p * 4, true));
          }

          const allPts: [number, number][] = [];
          for (let i = 0; i < numPoints; i++) {
            const x = dv.getFloat64(pointsOffset + i * 16, true);
            const y = dv.getFloat64(pointsOffset + i * 16 + 8, true);
            allPts.push([x, y]);
            if (sampleCoords.length < 16 && Number.isFinite(x) && Number.isFinite(y)) {
              sampleCoords.push([x, y]);
            }
          }

          const parts: [number, number][][] = [];
          for (let p = 0; p < numParts; p++) {
            const startIdx = Math.max(0, partStarts[p]);
            const endIdx = p + 1 < numParts ? Math.min(allPts.length, partStarts[p + 1]) : allPts.length;
            const partPts = allPts
              .slice(startIdx, endIdx)
              .filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
            if (partPts.length >= (isPolygon ? 3 : 2)) {
              parts.push(partPts);
            }
          }

          if (parts.length > 0) {
            records.push({
              recordNumber: recNum,
              geometry: isPolygon ? { type: 'Polygon', parts } : { type: 'PolyLine', parts },
            });
          }
        }
      }
    }

    offset += contentBytes;
  }

  return { shapeType, records, sampleCoords };
}

function buildPolygonGeoJsonGeometry(
  rawParts: [number, number][][],
  transform: (pt: [number, number]) => [number, number]
): GeoJsonFeature['geometry'] | null {
  if (rawParts.length === 0) return null;

  const polygons: [number, number][][][] = [];

  for (let i = 0; i < rawParts.length; i++) {
    const rawPart = closeRingXY(rawParts[i]);
    if (rawPart.length < 4) continue;
    const areaXY = signedRingAreaXY(rawPart);
    const transformedRing = closeRingXY(rawPart.map(transform));
    if (transformedRing.length < 4) continue;

    // ESRI Shapefile spec: Outer rings have negative signed area (CW), holes have positive signed area (CCW)
    const isHole = areaXY > 0 && polygons.length > 0;
    if (isHole) {
      polygons[polygons.length - 1].push(transformedRing);
    } else {
      polygons.push([transformedRing]);
    }
  }

  if (polygons.length === 0) return null;
  if (polygons.length === 1) {
    return {
      type: 'Polygon',
      coordinates: polygons[0],
    };
  }
  return {
    type: 'MultiPolygon',
    coordinates: polygons,
  };
}

/**
 * Converts a complete ESRI Shapefile bundle (`.shp`, optional `.dbf`, `.prj`, `.cpg`)
 * into a clean WGS84 (`EPSG:4326`) GeoJSON FeatureCollection preserving all feature attributes.
 */
export function parseShapefileBundle(input: ShapefileParseBundleInput): ShapefileParseResult {
  try {
    const parsedShp = parseBinaryShp(input.shpBuffer);
    if (parsedShp.records.length === 0) {
      return {
        ok: false,
        errorSomali: `Faylka Shapefile "${input.baseName}.shp" kama koobna wax geometry ah.`,
      };
    }

    const dbfRows = input.dbfBuffer
      ? parseBinaryDbf(input.dbfBuffer, input.cpgText)
      : [];

    const crsInfo = buildWgs84TransformFromPrj(input.prjText, parsedShp.sampleCoords);
    const warnings = [...crsInfo.warnings];

    if (!input.dbfBuffer) {
      warnings.push(
        `Faylka "${input.baseName}.dbf" lama helin — sifada (attributes) maqan yihiin laakiin geometry-ga waa la soo raray.`
      );
    }

    const features: GeoJsonFeature[] = [];
    parsedShp.records.forEach((rec, idx) => {
      const attrs = dbfRows[idx] ? { ...dbfRows[idx] } : {};
      if (attrs.__dbfDeleted) return;
      delete attrs.__dbfDeleted;

      let geom: GeoJsonFeature['geometry'] | null = null;
      if (rec.geometry.type === 'Point') {
        geom = {
          type: 'Point',
          coordinates: crsInfo.transform(rec.geometry.coord),
        };
      } else if (rec.geometry.type === 'MultiPoint') {
        const coords = rec.geometry.coords.map(crsInfo.transform);
        if (coords.length === 1) {
          geom = { type: 'Point', coordinates: coords[0] };
        } else if (coords.length > 1) {
          geom = { type: 'MultiPoint', coordinates: coords };
        }
      } else if (rec.geometry.type === 'PolyLine') {
        const lines = rec.geometry.parts.map((part) => part.map(crsInfo.transform));
        if (lines.length === 1) {
          geom = { type: 'LineString', coordinates: lines[0] };
        } else if (lines.length > 1) {
          geom = { type: 'MultiLineString', coordinates: lines };
        }
      } else if (rec.geometry.type === 'Polygon') {
        geom = buildPolygonGeoJsonGeometry(rec.geometry.parts, crsInfo.transform);
      }

      if (!geom) return;
      features.push({
        type: 'Feature',
        properties: {
          ...attrs,
          __sourceCrs: crsInfo.detectedCrs,
        },
        geometry: geom,
      });
    });

    if (features.length === 0) {
      return {
        ok: false,
        errorSomali: `Shapefile "${input.baseName}.shp" lagama soo saarin wax geometry ah oo shaqeynaya.`,
      };
    }

    return {
      ok: true,
      geoJson: {
        type: 'FeatureCollection',
        name: input.baseName,
        features,
      },
      featureCount: features.length,
      detectedCrs: crsInfo.detectedCrs,
      wasReprojected: crsInfo.wasReprojected,
      warnings,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Khalad akhrinta Shapefile';
    return {
      ok: false,
      errorSomali: `Faylka Shapefile "${input.baseName}" lama akhrin karo: ${msg}`,
    };
  }
}
