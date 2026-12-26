// TEMPORARY, test/real-installers only. Prints the pictures into the job log.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
if (existsSync('out')) for (const file of readdirSync('out').filter(name => name.endsWith('.jpg'))) {
  const data = readFileSync(`out/${file}`).toString('base64');
  if (data.length > 700000) { console.log(`too large: ${file}`); continue; }
  console.log(`PICTURE ${file}`); for (let i = 0; i < data.length; i += 4000) console.log(`PIC:${data.slice(i, i + 4000)}`); console.log('PICTURE END');
}
