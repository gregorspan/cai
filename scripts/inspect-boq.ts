import * as XLSX from 'xlsx';
import { readFileSync } from 'fs';
for (const f of process.argv.slice(2)) {
  const wb = XLSX.read(readFileSync(f));
  console.log(`\n===== ${f} sheets=${JSON.stringify(wb.SheetNames)}`);
  for (const s of wb.SheetNames) {
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[s], { header: 1, defval: null });
    console.log(`--- sheet ${s} rows=${rows.length} ref=${wb.Sheets[s]['!ref']}`);
    rows.forEach((r, i) => console.log(i, JSON.stringify(r)));
  }
}
