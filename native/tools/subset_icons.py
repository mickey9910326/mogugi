"""Cuts the Material Design Icons font down to the icons mogugi uses.

    pip install fonttools
    python native/tools/subset_icons.py        (after npm ci in front/)

Reads the mdi-* names in front/src and native/ui, writes ui/assets/mdi.ttf and
ui/icons.slint, which names each icon.
"""
import re
from pathlib import Path

from fontTools import subset

root = Path(__file__).resolve().parents[2]
font = root / "front/node_modules/@mdi/font"
codes = dict(re.findall(r"\.(mdi-[a-z0-9-]+)::before\s*\{\s*content:\s*\"\\([0-9A-F]+)\"",
                        (font / "css/materialdesignicons.css").read_text(encoding="utf8")))
used = set()
for d in ("front/src", "native/ui", "native/src"):
    for f in (root / d).rglob("*"):
        if f.suffix in (".vue", ".ts", ".rs", ".slint") and f.name != "icons.slint":
            used |= set(re.findall(r"mdi-[a-z0-9]+(?:-[a-z0-9]+)*", f.read_text(encoding="utf8")))
            used |= {"mdi-" + n for n in re.findall(r"Mdi\.([a-z0-9-]+)", f.read_text(encoding="utf8"))}
names = sorted(used & codes.keys())
opt = subset.Options(hinting=False, layout_features=[])
f = subset.load_font(str(font / "fonts/materialdesignicons-webfont.ttf"), opt)
s = subset.Subsetter(opt)
s.populate(unicodes=[int(codes[n], 16) for n in names])
s.subset(f)
subset.save_font(f, str(root / "native/ui/assets/mdi.ttf"), opt)

lines = ["// Written by native/tools/subset_icons.py; Material Design Icons, Apache-2.0.",
         'import "assets/mdi.ttf";', "", "export global Mdi {",
         '    out property <string> font: "Material Design Icons";',
         "    /// The character of an icon by its mdi-* name, for names that come from the scripts.",
         "    public pure function char(name: string) -> string {"]
for n in names:
    lines.append(f'        if (name == "{n}") {{ return "\\u{{{codes[n].lower()}}}"; }}')
lines += ['        return "";', "    }"]
for n in names:
    lines.append(f'    out property <string> {n[4:]}: "\\u{{{codes[n].lower()}}}";')
lines.append("}")
(root / "native/ui/icons.slint").write_text("\n".join(lines) + "\n", encoding="utf8", newline="\n")
print(len(names), "icons")
