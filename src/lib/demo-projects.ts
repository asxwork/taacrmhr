// Demo projects (Inventory → Projects → "Load demo projects"): a handful of made-up projects with photos, payment
// plans, amenities, blocks and units, so the project cards and pages can be seen with data. Everything created is
// remembered in one setting and "Remove demo projects" deletes exactly that, leaving real data alone.
import { db } from "./db";
import { saveDemoPhoto } from "./demo-photos";
import { deleteUpload } from "./files";

const KEY = "demo.projects";
type Made = { projects: string[]; developers: string[]; areas: string[]; files: string[] };

export async function demoProjectsLoaded() {
  return !!(await db.setting.findUnique({ where: { key: KEY } }));
}

const DEVELOPERS = [
  { name: "Harbour Line Builders (Demo)", city: "Karachi", since: "2004", contactName: "Sales office", phone: "+92 300 0000001" },
  { name: "Greenfield Estates (Demo)", city: "Karachi", since: "2011", contactName: "Sales office", phone: "+92 300 0000002" },
  { name: "Skyward Developers (Demo)", city: "Karachi", since: "2016", contactName: "Sales office", phone: "+92 300 0000003" },
];
const AREAS = [
  { name: "DHA Phase 8", kind: "Phase / sector", tags: "Sea front, Investment, Family", landmarks: "Sea view promenade\nGolf club\nMain boulevard" },
  { name: "Clifton Block 4", kind: "Commercial area", tags: "Prime, Rental yield", landmarks: "Shopping malls\nHospitals\nSchools" },
  { name: "Scheme 33", kind: "Housing society", tags: "Affordable, Plots, Family", landmarks: "Super Highway\nUniversity road\nMosques and parks" },
  { name: "Gulshan-e-Iqbal Block 13", kind: "Town", tags: "Family, Schools", landmarks: "University\nMain market\nPark" },
];

type Spec = {
  name: string; code: string; developer: number; area: number; status: "upcoming" | "active" | "completed"; kind: string;
  types: string[]; launchPrice: number; priceTo: number; down: number; inst: number; freq: string; poss: number;
  floors?: number; buildings?: number; totalUnits: number; landArea: string; launch: string; start: string; handover: string;
  amenities: string[]; nearby: string[]; about: string; photo: "tower" | "plot";
  blocks: { name: string; units: { type: string; size: number; unit?: string; beds?: number; price: number; n: number }[] }[];
};

const PROJECTS: Spec[] = [
  {
    name: "Sea View Towers (Demo)", code: "SVT", developer: 0, area: 0, status: "active", kind: "residential", types: ["Apartment", "Penthouse"],
    launchPrice: 28_500_000, priceTo: 95_000_000, down: 20, inst: 36, freq: "monthly", poss: 10, floors: 32, buildings: 2, totalUnits: 240,
    landArea: "2.5 acres", launch: "Mar 2025", start: "Jun 2025", handover: "Dec 2028",
    amenities: ["Swimming pool", "Gym", "Kids play area", "Gated & 24/7 security", "Backup power", "Lifts", "Parking", "CCTV"],
    nearby: ["Beach front — 2 min", "Golf club — 5 min", "International school — 8 min", "Hospital — 10 min"],
    about: "Two 32-floor towers facing the sea, with 2, 3 and 4 bedroom apartments and duplex penthouses. Every apartment has a sea-facing balcony, and the podium has a pool deck, gym and kids' area.",
    photo: "tower",
    blocks: [
      { name: "Tower A", units: [{ type: "Apartment", size: 1450, beds: 2, price: 28_500_000, n: 6 }, { type: "Apartment", size: 2100, beds: 3, price: 42_000_000, n: 5 }] },
      { name: "Tower B", units: [{ type: "Apartment", size: 2800, beds: 4, price: 61_000_000, n: 4 }, { type: "Penthouse", size: 4200, beds: 5, price: 95_000_000, n: 2 }] },
    ],
  },
  {
    name: "Palm Residency (Demo)", code: "PR", developer: 1, area: 2, status: "active", kind: "residential", types: ["Villa", "Plot"],
    launchPrice: 9_500_000, priceTo: 48_000_000, down: 15, inst: 48, freq: "monthly", poss: 10, totalUnits: 520,
    landArea: "85 acres", launch: "Jan 2024", start: "Apr 2024", handover: "Jun 2027",
    amenities: ["Mosque", "Park / green area", "Gated & 24/7 security", "Community centre", "Commercial area", "Jogging track", "Water supply"],
    nearby: ["Super Highway — 3 min", "University — 12 min", "Main market — 6 min"],
    about: "A gated community of 120, 240 and 500 sq yd plots and ready-built villas, with wide roads, parks in every block, a central mosque and a commercial strip.",
    photo: "plot",
    blocks: [
      { name: "Block A", units: [{ type: "Plot", size: 120, unit: "sqyd", price: 9_500_000, n: 6 }, { type: "Plot", size: 240, unit: "sqyd", price: 17_500_000, n: 5 }] },
      { name: "Block B", units: [{ type: "Villa", size: 240, unit: "sqyd", beds: 4, price: 36_000_000, n: 4 }, { type: "Villa", size: 500, unit: "sqyd", beds: 5, price: 48_000_000, n: 2 }] },
    ],
  },
  {
    name: "Skyline Business Centre (Demo)", code: "SBC", developer: 2, area: 1, status: "upcoming", kind: "commercial", types: ["Shop", "Office"],
    launchPrice: 12_000_000, priceTo: 70_000_000, down: 25, inst: 24, freq: "quarterly", poss: 15, floors: 18, buildings: 1, totalUnits: 160,
    landArea: "1 acre", launch: "Feb 2027", start: "May 2027", handover: "Dec 2030",
    amenities: ["Lifts", "Parking", "Backup power", "CCTV", "Gated & 24/7 security"],
    nearby: ["Shopping malls — 2 min", "Main boulevard — 1 min", "Hospital — 7 min"],
    about: "Ground and mezzanine shops with offices above, on a corner plot with three road frontages. Basement parking on two levels and a food court on the first floor.",
    photo: "tower",
    blocks: [{ name: "Main", units: [{ type: "Shop", size: 350, price: 22_000_000, n: 5 }, { type: "Office", size: 900, price: 12_000_000, n: 6 }, { type: "Office", size: 2600, price: 70_000_000, n: 2 }] }],
  },
  {
    name: "Garden Heights (Demo)", code: "GH", developer: 1, area: 3, status: "completed", kind: "residential", types: ["Apartment"],
    launchPrice: 14_000_000, priceTo: 26_000_000, down: 30, inst: 12, freq: "monthly", poss: 0, floors: 12, buildings: 3, totalUnits: 180,
    landArea: "3 acres", launch: "Aug 2020", start: "Nov 2020", handover: "Jun 2024",
    amenities: ["Park / green area", "Kids play area", "Mosque", "Lifts", "Parking", "Backup power", "Water supply"],
    nearby: ["University — 5 min", "Main market — 3 min", "Schools — 4 min"],
    about: "Ready-to-move 2 and 3 bedroom family apartments around a central garden. Possession on the spot; a few units are left with an easy 12-month plan.",
    photo: "tower",
    blocks: [{ name: "Block 1", units: [{ type: "Apartment", size: 1100, beds: 2, price: 14_000_000, n: 5 }] }, { name: "Block 2", units: [{ type: "Apartment", size: 1650, beds: 3, price: 26_000_000, n: 5 }] }],
  },
  {
    name: "Marina Bay Villas (Demo)", code: "MBV", developer: 0, area: 0, status: "upcoming", kind: "residential", types: ["Villa", "Townhouse"],
    launchPrice: 65_000_000, priceTo: 180_000_000, down: 20, inst: 40, freq: "quarterly", poss: 10, totalUnits: 64,
    landArea: "12 acres", launch: "Mar 2027", start: "Jul 2027", handover: "Dec 2030",
    amenities: ["Swimming pool", "Gym", "Gated & 24/7 security", "Park / green area", "Community centre", "CCTV"],
    nearby: ["Beach front — 1 min", "Golf club — 4 min", "Marina — 3 min"],
    about: "64 waterfront townhouses and villas, each with a private garden and roof terrace, in a gated enclave with a clubhouse and pool.",
    photo: "plot",
    blocks: [{ name: "Waterfront", units: [{ type: "Townhouse", size: 3200, beds: 4, price: 65_000_000, n: 4 }, { type: "Villa", size: 6500, beds: 6, price: 180_000_000, n: 2 }] }],
  },
  {
    name: "Metro Studios (Demo)", code: "MS", developer: 2, area: 3, status: "active", kind: "mixed", types: ["Studio", "Apartment", "Shop"],
    launchPrice: 6_500_000, priceTo: 19_000_000, down: 10, inst: 60, freq: "monthly", poss: 10, floors: 15, buildings: 1, totalUnits: 210,
    landArea: "0.8 acres", launch: "Sep 2025", start: "Jan 2026", handover: "Jun 2029",
    amenities: ["Gym", "Lifts", "Parking", "Backup power", "Commercial area", "CCTV"],
    nearby: ["University — 3 min", "Metro bus stop — 1 min", "Main market — 2 min"],
    about: "Studios and 1–2 bedroom apartments over a row of shops, made for students, young professionals and rental investors. Long 5-year instalment plan.",
    photo: "tower",
    blocks: [{ name: "Main", units: [{ type: "Studio", size: 450, beds: 0, price: 6_500_000, n: 6 }, { type: "Apartment", size: 850, beds: 1, price: 11_000_000, n: 5 }, { type: "Shop", size: 300, price: 19_000_000, n: 3 }] }],
  },
];

const STATUSES = ["available", "available", "available", "hold", "booked", "sold"];

export async function loadDemoProjects() {
  if (await demoProjectsLoaded()) return { error: "Demo projects are already loaded." };
  const made: Made = { projects: [], developers: [], areas: [], files: [] };
  // Save what's made as we go, so a half-finished load can still be removed.
  const save = () => db.setting.upsert({ where: { key: KEY }, update: { value: JSON.stringify(made) }, create: { key: KEY, value: JSON.stringify(made) } });
  await save();

  for (const d of DEVELOPERS) {
    if (await db.developer.findUnique({ where: { name: d.name } })) continue;
    const row = await db.developer.create({ data: { ...d, notes: "Demo developer — remove with “Remove demo projects”." } });
    made.developers.push(row.id);
  }
  for (const [i, a] of AREAS.entries()) {
    if (await db.inventoryArea.findUnique({ where: { name: a.name } })) continue;
    const photo = await saveDemoPhoto("areas", 900 + i, i === 2 ? "plot" : "tower");
    made.files.push(photo);
    const row = await db.inventoryArea.create({ data: { ...a, city: "Karachi", photo, notes: "Demo area — remove with “Remove demo projects”." } });
    made.areas.push(row.id);
  }
  await save();

  for (const [pi, s] of PROJECTS.entries()) {
    if (await db.project.findUnique({ where: { name: s.name } })) continue;
    const p = await db.project.create({
      data: {
        name: s.name, code: s.code, developer: DEVELOPERS[s.developer]!.name, location: AREAS[s.area]!.name, city: "Karachi", kind: s.kind, status: s.status,
        description: s.about, planDownPct: s.down, planInstallments: s.inst, planFrequency: s.freq, planPossessionPct: s.poss,
        possession: s.handover, launchPrice: s.launchPrice, priceTo: s.priceTo, propertyTypes: s.types.join(", "), totalUnits: s.totalUnits,
        floors: s.floors ?? null, buildings: s.buildings ?? null, landArea: s.landArea, amenities: s.amenities.join("\n"), nearby: s.nearby.join("\n"),
        launchDate: s.launch, constructionStart: s.start, handover: s.handover,
      },
    });
    made.projects.push(p.id);
    await save();
    for (let k = 0; k < 4; k++) {
      const path = await saveDemoPhoto("projects", pi * 10 + k + 1, k === 3 ? (s.photo === "tower" ? "plot" : "tower") : s.photo);
      made.files.push(path);
      await db.projectImage.create({ data: { projectId: p.id, path, sortOrder: k } });
    }
    let n = 0;
    for (const [bi, b] of s.blocks.entries()) {
      const block = await db.block.create({ data: { projectId: p.id, name: b.name, sortOrder: bi } });
      for (const u of b.units) {
        for (let j = 0; j < u.n; j++) {
          n++;
          await db.unit.create({
            data: {
              listingType: "project", purpose: "sale", projectId: p.id, blockId: block.id, area: AREAS[s.area]!.name,
              unitNo: `${s.code}-${b.name.replace(/\W/g, "").slice(0, 6).toUpperCase()}-${String(n).padStart(3, "0")}`,
              type: u.type, size: u.size, sizeUnit: u.unit ?? "sqft", bedrooms: u.beds ?? null, bathrooms: u.beds ? u.beds + 1 : null,
              floor: s.floors ? String(1 + ((n * 3) % s.floors)) : null, corner: n % 5 === 0, parkFacing: n % 4 === 0,
              price: Math.round(u.price * (1 + (j % 3) * 0.04)), status: STATUSES[(n + pi) % STATUSES.length]!, notes: "Demo unit",
            },
          });
        }
      }
    }
  }
  await save();
  return { ok: true as const, projects: made.projects.length };
}

export async function removeDemoProjects() {
  const row = await db.setting.findUnique({ where: { key: KEY } });
  if (!row) return { error: "No demo projects are loaded." };
  const made = JSON.parse(row.value) as Made;
  // Photos and files added to the demo projects later go too.
  const [imgs, docs] = await Promise.all([
    db.projectImage.findMany({ where: { projectId: { in: made.projects } }, select: { path: true } }),
    db.projectFile.findMany({ where: { projectId: { in: made.projects } }, select: { path: true } }),
  ]);
  const files = new Set([...made.files, ...imgs.map((i) => i.path), ...docs.map((d) => d.path)]);
  await db.unit.deleteMany({ where: { projectId: { in: made.projects } } });
  await db.project.deleteMany({ where: { id: { in: made.projects } } }); // blocks, photos and files go with them
  await db.developer.deleteMany({ where: { id: { in: made.developers } } });
  await db.inventoryArea.deleteMany({ where: { id: { in: made.areas } } });
  for (const f of files) await deleteUpload(f).catch(() => null);
  await db.setting.delete({ where: { key: KEY } });
  return { ok: true as const, projects: made.projects.length };
}
