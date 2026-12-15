// Puts the AMS icon and name into AMS.exe without Wine (pure JS), so building on Linux works.
const fs = require("node:fs");
const path = require("node:path");
exports.default = async function (ctx) {
  if (ctx.electronPlatformName !== "win32") return;
  const ResEdit = await import("resedit");
  const PE = await import("pe-library");
  const exe = path.join(ctx.appOutDir, `${ctx.packager.appInfo.productFilename}.exe`);
  const res = ResEdit.default ?? ResEdit, pe = PE.default ?? PE;
  const file = pe.NtExecutable.from(fs.readFileSync(exe), { ignoreCert: true });
  const r = pe.NtExecutableResource.from(file);
  const ico = res.Data.IconFile.from(fs.readFileSync(path.join(__dirname, "icon.ico")));
  res.Resource.IconGroupEntry.replaceIconsForResource(r.entries, 1, 1033, ico.icons.map((i) => i.data));
  const vi = res.Resource.VersionInfo.fromEntries(r.entries)[0];
  if (vi) {
    const v = ctx.packager.appInfo.version.split(".").map(Number);
    vi.setFileVersion(v[0], v[1], v[2], 0); vi.setProductVersion(v[0], v[1], v[2], 0);
    vi.setStringValues({ lang: 1033, codepage: 1200 }, { ProductName: "AMS", FileDescription: "AMS — The Advisor Associates", CompanyName: "The Advisor Associates", OriginalFilename: "AMS.exe", InternalName: "AMS" });
    vi.outputToResourceEntries(r.entries);
  }
  r.outputResource(file);
  fs.writeFileSync(exe, Buffer.from(file.generate()));
};
