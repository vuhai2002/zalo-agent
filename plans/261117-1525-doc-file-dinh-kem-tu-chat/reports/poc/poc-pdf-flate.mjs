// PoC: a PDF whose page content stream is a Flate bomb. Measures external memory while
// unpdf/pdfjs extracts text. Runs fine inside a worker (heap limits do not cover typed arrays).
import zlib from 'node:zlib';
const [unpdfPath, mbArg] = process.argv.slice(2);
const { extractText, getDocumentProxy } = await import((await import('node:url')).pathToFileURL(unpdfPath).href);
const decodedMB = Number(mbArg || 64);
const body = Buffer.concat([Buffer.from('BT /F1 12 Tf 10 10 Td (hello) Tj ET\n'), Buffer.alloc(decodedMB * 1048576, 0x20)]);
const comp = zlib.deflateSync(body, { level: 9 });
const objs = [
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
  null,
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
];
const parts = [Buffer.from('%PDF-1.4\n')]; const offs = []; let len = parts[0].length;
objs.forEach((o, i) => {
  offs.push(len);
  const b = o === null
    ? Buffer.concat([Buffer.from(`${i + 1} 0 obj\n<< /Length ${comp.length} /Filter /FlateDecode >>\nstream\n`), comp, Buffer.from('\nendstream\nendobj\n')])
    : Buffer.from(`${i + 1} 0 obj\n${o}\nendobj\n`);
  parts.push(b); len += b.length;
});
const xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${len}\n%%EOF\n`;
parts.push(Buffer.from(xref));
const pdf = Buffer.concat(parts);
let peak = 0; const iv = setInterval(() => { peak = Math.max(peak, process.memoryUsage().arrayBuffers); }, 5);
const t0 = Date.now(); let r;
try { const doc = await getDocumentProxy(new Uint8Array(pdf)); const { text } = await extractText(doc, { mergePages: true }); r = 'ok text=' + JSON.stringify(text.slice(0, 20)); }
catch (e) { r = 'err ' + e.message.slice(0, 80); }
clearInterval(iv); peak = Math.max(peak, process.memoryUsage().arrayBuffers);
console.log(JSON.stringify({ pdfKB: Math.round(pdf.length / 1024), decodedMB, result: r, ms: Date.now() - t0, peakArrayBuffersMB: Math.round(peak / 1048576) }));
