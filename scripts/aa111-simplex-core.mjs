// The compiled simplex core (app/aa111test/lib/automix/simplex-core.as.txt) → its bytes as a module, simplex-core.ts.
import fs from "node:fs";
const bytes = fs.readFileSync(process.argv[2]);
fs.writeFileSync(
  new URL("../app/aa111test/lib/automix/simplex-core.ts", import.meta.url),
  `// Compiled from simplex-core.as.txt (its header says how). Not written by hand.\nexport const CORE = "${bytes.toString("base64")}";\n`
);
console.log(bytes.length, "bytes");
