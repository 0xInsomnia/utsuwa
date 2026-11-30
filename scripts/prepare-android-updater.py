#!/usr/bin/env python3
"""Install the app-owned updater bridge into the generated Android project."""
from pathlib import Path
import shutil
import xml.etree.ElementTree as ET

root = Path(__file__).resolve().parents[1]
main = root / "src-tauri/gen/android/app/src/main"
assert main.is_dir(), main
package_dir = main / "java/com/zeroxinsomnia/neliel"
package_dir.mkdir(parents=True, exist_ok=True)
shutil.copyfile(root / "src-tauri/android-updater/NelielUpdaterPlugin.kt", package_dir / "NelielUpdaterPlugin.kt")

ns = "http://schemas.android.com/apk/res/android"
ET.register_namespace("android", ns)
a = lambda s: "{"+ns+"}"+s
manifest = main / "AndroidManifest.xml"
tree = ET.parse(manifest)
doc = tree.getroot()
permission = "android.permission.REQUEST_INSTALL_PACKAGES"
if not any(x.get(a("name")) == permission for x in doc.findall("uses-permission")):
    doc.insert(0, ET.Element("uses-permission",{a("name"):permission}))
app = doc.find("application")
assert app is not None
provider_name = "com.zeroxinsomnia.neliel.NelielUpdateFileProvider"
if not any(x.get(a("name")) == provider_name for x in app.findall("provider")):
    provider = ET.SubElement(app,"provider",{a("name"):provider_name,a("authorities"):"com.zeroxinsomnia.neliel.nelielupdates",a("exported"):"false",a("grantUriPermissions"):"true"})
    ET.SubElement(provider,"meta-data",{a("name"):"android.support.FILE_PROVIDER_PATHS",a("resource"):"@xml/neliel_update_paths"})
tree.write(manifest,encoding="utf-8",xml_declaration=True)
xml = main / "res/xml"
xml.mkdir(parents=True,exist_ok=True)
(xml/"neliel_update_paths.xml").write_text('<paths xmlns:android="http://schemas.android.com/apk/res/android"><cache-path name="neliel_updates" path="neliel-updates/" /></paths>\n')
print("Native updater bridge and restricted cache FileProvider installed.")
