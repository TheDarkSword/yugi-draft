import { writeFile } from "node:fs/promises";

const SITE = "https://ygoprodeck.com";
const OUTPUT = new URL("../src-tauri/resources/cubes/fixed.json", import.meta.url);
const HEADERS = { "User-Agent": "yugi-draft cube updater" };
/** The pools the Master Duel Arena offers as "Goat Format" and "Edison Format", with its covers. */
const CUBES = [
  { id: "goat", format: "Goat", cube: 10400, cover: 73915051 },
  { id: "edison", format: "Edison", cube: 15094, cover: 9748752 },
];

async function get(url, init) {
  const response = await fetch(url, { ...init, headers: { ...HEADERS, ...init?.headers } });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response;
}

const cubes = [];
for (const { id, format, cube, cover } of CUBES) {
  const page = await (await get(`${SITE}/cube/view-cube/${cube}`)).text();
  const title = page.match(/<title>(.*?) \(\d+ cards\) - YGOPRODeck<\/title>/)?.[1];
  const download = await get(`${SITE}/api/cube/downloadCube.php`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `cubeid=${cube}`,
  });
  const list = (await download.json()).cube_list;
  if (!title || !Array.isArray(list) || list.length === 0)
    throw new Error(`cube ${cube}: unexpected page or list`);
  const cards = [...new Set(list.map((card) => Number(card.id)))].sort((a, b) => a - b);
  cubes.push({
    id,
    name: `${format} Cube`,
    title,
    format,
    source: `${SITE}/cube/view-cube/${cube}`,
    cover,
    cards,
  });
  console.log(`${title}: ${cards.length} cards`);
}

const json = JSON.stringify({ cubes }, null, 1).replace(
  /\[\n\s+([\d,\n\s]+?)\n\s+\]/g,
  (_, codes) => `[${codes.replace(/\s+/g, "")}]`,
);
await writeFile(OUTPUT, `${json}\n`);
