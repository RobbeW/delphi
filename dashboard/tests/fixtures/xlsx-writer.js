'use strict';
/* Minimal XLSX writer for tests and the demo planner: one sheet, inline strings only. */
const zlib = require('node:zlib');

function crc32(buf) {
  if (zlib.crc32) return zlib.crc32(buf) >>> 0;
  let c, crc = 0xFFFFFFFF;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xFF;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function zip(files) {
  const locals = [], centrals = [];
  let offset = 0;
  for (const [name, text] of files) {
    const data = Buffer.from(text, 'utf8');
    const comp = zlib.deflateRawSync(data);
    const nameBuf = Buffer.from(name, 'utf8');
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(nameBuf.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8); central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc, 16); central.writeUInt32LE(comp.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, comp);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + comp.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const col = (i) => String.fromCharCode(65 + i);

/** rows: array of arrays of strings → .xlsx Buffer */
function xlsx(rows, sheetName = 'Worksheet') {
  const sheetRows = rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) =>
    `<c r="${col(ci)}${ri + 1}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`).join('')}</row>`).join('');
  return zip([
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'],
    ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${esc(sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'],
    ['xl/worksheets/sheet1.xml', `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRows}</sheetData></worksheet>`]
  ]);
}

/** Synthetic Smartschool-style planner week for class 3NW2 (no real names). */
function demoPlannerRows() {
  const H = ['Datum', 'Tijd', 'Type', 'Titel', 'Organisatoren', 'Deelnemers', 'Vakken', 'Locatie'];
  return [H,
    ['02/11/2026', 'Hele dag', 'Kalender Leerlingen j3 (schoolkalender)', 'Herfstvakantie', 'Directie', 'undefined', 'undefined', 'undefined'],
    ['05/11/2026', 'Hele dag', 'Kalender Leerlingen j3 (schoolkalender)', 'Herfstvakantie', 'Directie', 'undefined', 'undefined', 'undefined'],
    ['09/11/2026', '11:15 - 12:05', 'Lesfiche', 'IW_J3: Selectie', 'Leerkracht A', '3NW2', 'Informaticawetenschappen', 'A2.01'],
    ['09/11/2026', '13:15 - 14:05', 'Persoonlijke kalender', 'Overleg', 'Leerkracht A', 'Collega B', 'undefined', 'A2.01'],
    ['12/11/2026', '08:30 - 09:20', 'Lesfiche', 'AI_J3: Toepassingen', 'Leerkracht A', '3NW2', 'Design Thinking & AI', 'C1.04'],
    ['12/11/2026', '08:30', '⚑ Grote Overhoring (opdracht)', 'Toets selectie in Python', 'Leerkracht A', '3NW2', 'Informaticawetenschappen', 'C1.04'],
    ['12/11/2026', '16:00 - 16:50', '⚑ Taak in de studie (opdracht)', 'Toets (herkansing)', 'Leerkracht A', 'Leerling X, Leerling Y', 'Informaticawetenschappen', 'OLC1'],
    ['13/11/2026', '10:25 - 11:15', 'Lesfiche', 'IW_J1: Bebras', 'Leerkracht A', '1STEAM2', 'Informaticawetenschappen', 'OLC1']
  ];
}

module.exports = { xlsx, zip, demoPlannerRows };
