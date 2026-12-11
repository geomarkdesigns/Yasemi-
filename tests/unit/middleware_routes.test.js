// Route classification used by the production middleware (node tests/unit/middleware_routes.test.js)
const fs = require("fs"), os = require("os"), path = require("path"), assert = require("assert");
const src = fs.readFileSync(path.join(__dirname, "../../deploy/middleware.js"), "utf8")
  .replace("export default async function middleware", "async function middleware").replace("export const config", "const config") + "\nmodule.exports = { isKnown, config };";
const f = path.join(os.tmpdir(), "yiasemi_mw_" + process.pid + ".js"); fs.writeFileSync(f, src);
const { isKnown, config } = require(f);
// images and fonts bypass the middleware; everything else (pages, 404s, gate) goes through it
const m = new RegExp("^" + config.matcher[0] + "$");
for (const p of ["/", "/menu", "/el/visit", "/__access", "/nope", "/sitemap.xml", "/js/main.js"]) assert.ok(m.test(p), "middleware must run for " + p);
for (const p of ["/images/og.jpg", "/fonts/commissioner-latin.woff2"]) assert.ok(!m.test(p), "middleware must skip " + p);
const known = ["/", "/el", "/menu", "/photos", "/visit", "/credits", "/privacy", "/el/menu", "/el/photos", "/el/visit", "/el/credits", "/el/privacy",
  "/menu/", "/el/", "/images/og.jpg", "/images/favicon.svg", "/fonts/gfs-didot-greek.woff2", "/css/style.css", "/js/main.js",
  "/sitemap.xml", "/robots.txt", "/manifest.webmanifest", "/favicon.ico"];
const unknown = ["/nope", "/el/nope", "/menu.html", "/index.html", "/el/menu/extra", "/images/../x", "/.env", "/elmenu", "/admin", "/images/", "/404"];
known.forEach((p) => assert.ok(isKnown(p), "should be known: " + p));
unknown.forEach((p) => assert.ok(!isKnown(p), "should be 404: " + p));
fs.unlinkSync(f);
console.log(`middleware routes OK (${known.length} known, ${unknown.length} unknown)`);
